import { readFile, writeFile, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const MAX_TEXT = 5_000_000,
  MAX_PIXELS = 20_000_000;
function checkText(segments) {
  const total = segments.reduce((sum, item) => sum + item.text.length, 0);
  if (total > MAX_TEXT)
    throw new Error("Nội dung trích xuất vượt giới hạn 5 triệu ký tự.");
  if (!segments.some((item) => item.text.trim()))
    throw new Error("Không tìm thấy chữ trong tài liệu.");
  return segments;
}
function imageDimensions(bytes, type) {
  if (type === "png" && bytes.length >= 24)
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  if (type === "jpeg") {
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 255) {
        offset++;
        continue;
      }
      const marker = bytes[offset + 1];
      if (marker === 0xd8 || marker === 0xd9) {
        offset += 2;
        continue;
      }
      const length = bytes.readUInt16BE(offset + 2);
      if (length < 2 || offset + length + 2 > bytes.length) break;
      if (
        [
          0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd,
          0xce, 0xcf,
        ].includes(marker)
      )
        return {
          height: bytes.readUInt16BE(offset + 5),
          width: bytes.readUInt16BE(offset + 7),
        };
      offset += length + 2;
    }
  }
  throw new Error("Không đọc được kích thước ảnh.");
}
function checkPixels(width, height) {
  if (!width || !height || width * height > MAX_PIXELS)
    throw new Error("Ảnh vượt giới hạn 20 triệu điểm ảnh.");
}
export function runOcr(
  path,
  {
    executable = process.env.TESSERACT_PATH || "tesseract",
    language = process.env.TESSERACT_LANG || "vie+eng",
    timeout = 60000,
  } = {},
) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, [path, "stdout", "-l", language], {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "",
      stderr = "",
      settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(value);
    };
    const timer = setTimeout(() => {
      child.kill();
      finish(new Error("OCR quá 60 giây cho một trang."));
    }, timeout);
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (data) => {
      stdout += data;
      if (stdout.length > MAX_TEXT) {
        child.kill();
        finish(new Error("Kết quả OCR quá lớn."));
      }
    });
    child.stderr.on("data", (data) => {
      if (stderr.length < 2000) stderr += data;
    });
    child.on("error", () =>
      finish(
        new Error(
          "Không chạy được Tesseract. Hãy cài Tesseract và dữ liệu ngôn ngữ vie+eng.",
        ),
      ),
    );
    child.on("close", (code) =>
      code === 0
        ? finish(null, stdout.trim())
        : finish(
            new Error(
              `OCR lỗi: ${stderr.trim().slice(0, 500) || `mã ${code}`}. Kiểm tra Tesseract và ngôn ngữ vie+eng.`,
            ),
          ),
    );
  });
}
function cellValue(cell) {
  const value = cell.value;
  if (value == null) return "";
  if (value instanceof Date) return value.toISOString();
  if (typeof value !== "object") return String(value);
  if ("formula" in value || "sharedFormula" in value)
    return value.result == null
      ? "[Công thức chưa có kết quả lưu]"
      : String(value.result);
  if (Array.isArray(value.richText))
    return value.richText.map((item) => item.text).join("");
  if (value.text != null) return String(value.text);
  if (value.error != null) return String(value.error);
  return "";
}
export async function extractDocument(document, path, { ocr = runOcr } = {}) {
  const segments = [],
    warnings = [];
  let total = 0;
  function append(text, location) {
    total += text.length;
    if (total > MAX_TEXT)
      throw new Error("Nội dung trích xuất vượt giới hạn 5 triệu ký tự.");
    segments.push({ text, location });
  }
  if (document.file_type === "png" || document.file_type === "jpeg") {
    const bytes = await readFile(path);
    const { width, height } = imageDimensions(bytes, document.file_type);
    checkPixels(width, height);
    const text = await ocr(path);
    if (text) append(text, "Ảnh");
  } else if (document.file_type === "docx") {
    const mammoth = await import("mammoth");
    const result = await mammoth.extractRawText({ path });
    const paragraphs = result.value
      .split(/\n\s*\n/)
      .map((text) => text.trim())
      .filter(Boolean);
    for (let i = 0; i < paragraphs.length; i++)
      append(paragraphs[i], `Đoạn ${i + 1}`);
    if (result.messages?.length)
      warnings.push("Một số định dạng DOCX có thể không được trích xuất.");
  } else if (document.file_type === "xlsx") {
    const ExcelJS = await import("exceljs");
    const workbook = new ExcelJS.default.Workbook();
    await workbook.xlsx.readFile(path);
    let cells = 0;
    for (const sheet of workbook.worksheets) {
      let buffer = [],
        start = 0,
        end = 0,
        length = 0;
      const flush = () => {
        if (buffer.length) {
          append(
            buffer.join("\n"),
            `Sheet ${sheet.name} · dòng ${start}–${end}`,
          );
          buffer = [];
          length = 0;
        }
      };
      sheet.eachRow((row, rowNumber) => {
        const values = [];
        row.eachCell((cell, column) => {
          if (++cells > 100000)
            throw new Error("Bảng tính vượt giới hạn 100.000 ô.");
          const value = cellValue(cell);
          if (value) values.push(`${row.getCell(column).address}: ${value}`);
        });
        if (!values.length) return;
        const line = values.join(" | ");
        if (length + line.length > 1600) flush();
        if (!buffer.length) start = rowNumber;
        end = rowNumber;
        buffer.push(line);
        length += line.length;
      });
      flush();
    }
  } else if (document.file_type === "pdf") {
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const bytes = new Uint8Array(await readFile(path));
    const task = pdfjs.getDocument({
      data: bytes,
      isEvalSupported: false,
      useSystemFonts: true,
    });
    const pdf = await task.promise;
    try {
      if (pdf.numPages > 100) throw new Error("PDF vượt giới hạn 100 trang.");
      for (let number = 1; number <= pdf.numPages; number++) {
        const page = await pdf.getPage(number);
        let text = "";
        try {
          if (document.ocr_mode !== "force")
            text = (await page.getTextContent()).items
              .map((item) => item.str || "")
              .join(" ")
              .trim();
          if (
            document.ocr_mode === "force" ||
            text.replace(/\s/g, "").length < 40
          ) {
            const pdfRequire = createRequire(
              import.meta.resolve("pdfjs-dist/legacy/build/pdf.mjs"),
            );
            const { createCanvas } = pdfRequire("@napi-rs/canvas");
            const viewport = page.getViewport({ scale: 1.5 });
            checkPixels(Math.ceil(viewport.width), Math.ceil(viewport.height));
            const canvas = createCanvas(
              Math.ceil(viewport.width),
              Math.ceil(viewport.height),
            );
            await page.render({
              canvasContext: canvas.getContext("2d"),
              viewport,
            }).promise;
            const temp = join(tmpdir(), `market-ocr-${randomUUID()}.png`);
            try {
              await writeFile(temp, canvas.toBuffer("image/png"), {
                flag: "wx",
              });
              const recognized = await ocr(temp);
              if (recognized) text = recognized;
              else if (!text)
                warnings.push(`Trang ${number}: OCR không nhận được chữ.`);
            } catch (error) {
              if (!text || document.ocr_mode === "force")
                throw new Error(`Trang ${number}: ${error.message}`);
              warnings.push(`Trang ${number}: ${error.message}`);
            } finally {
              await unlink(temp).catch(() => {});
            }
          }
          if (text) append(text, `Trang ${number}`);
        } finally {
          page.cleanup();
        }
      }
    } finally {
      await pdf.destroy();
    }
  } else throw new Error("Định dạng tài liệu không được hỗ trợ.");
  return { segments: checkText(segments), warnings };
}
