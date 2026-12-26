import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createWriteStream } from "node:fs";
import { finished } from "node:stream/promises";
import PDFDocument from "pdfkit";
import JSZip from "jszip";
import ExcelJS from "exceljs";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { extractDocument } from "../lib/document-extract.mjs";
import "../lib/article.mjs"; // Worker also loads JSDOM alongside the PDF renderer.
const { createCanvas } = createRequire(
  import.meta.resolve("pdfjs-dist/legacy/build/pdf.mjs"),
)("@napi-rs/canvas");

const original = process.cwd(),
  root = resolve(tmpdir()),
  dir = mkdtempSync(join(root, "market-doc-test-"));
if (dirname(resolve(dir)) !== root) throw new Error("Invalid test directory");
process.chdir(dir);
const { receiveUpload } = await import("../lib/upload.mjs");
const { validateDocument, documentPath } = await import("../lib/documents.mjs");
function dbSetup() {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE documents(id TEXT PRIMARY KEY,filename TEXT,storage_name TEXT,file_hash TEXT UNIQUE,file_type TEXT,file_size INTEGER,uploaded_at TEXT,ocr_mode TEXT,status TEXT,deleted_at TEXT);CREATE TABLE document_jobs(id INTEGER PRIMARY KEY,document_id TEXT,created_at TEXT,status TEXT)",
  );
  return db;
}
test.after(() => {
  process.chdir(original);
  rmSync(dir, { recursive: true, force: true });
});

test("tải PDF, chống trùng và trích xuất chữ theo trang", async () => {
  const path = join(dir, "sample.pdf"),
    pdf = new PDFDocument();
  const output = createWriteStream(path);
  pdf.pipe(output);
  pdf.text("Thi truong ca phe tang do nguon cung giam. ".repeat(5));
  pdf.addPage().text("Trang thu hai co du lieu cho tim kiem. ".repeat(5));
  pdf.end();
  await finished(output);
  const bytes = readFileSync(path),
    db = dbSetup();
  try {
    async function upload() {
      const form = new FormData();
      form.append(
        "file",
        new File([bytes], "sample.pdf", { type: "application/pdf" }),
      );
      form.append("ocrMode", "auto");
      return receiveUpload(
        new Request("http://localhost/api/documents", {
          method: "POST",
          body: form,
          duplex: "half",
        }),
        db,
      );
    }
    const first = await upload(),
      second = await upload();
    assert.equal(first.duplicate, false);
    assert.equal(second.duplicate, true);
    assert.equal(first.id, second.id);
    const doc = db.prepare("SELECT * FROM documents WHERE id=?").get(first.id);
    const result = await extractDocument(doc, documentPath(doc.storage_name), {
      ocr: async () => {
        throw Error("PDF có chữ không cần OCR");
      },
    });
    assert.equal(result.segments.length, 2);
    assert.equal(result.segments[1].location, "Trang 2");
    assert.match(result.segments[0].text, /ca phe/);
  } finally {
    db.close();
  }
});
test("đọc DOCX và XLSX giữ vị trí, ảnh dùng OCR", async () => {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
  );
  zip.file(
    "_rels/.rels",
    '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
  );
  zip.file(
    "word/document.xml",
    '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Du lieu Word</w:t></w:r></w:p></w:body></w:document>',
  );
  const docPath = join(dir, "sample.docx");
  await (
    await import("node:fs/promises")
  ).writeFile(docPath, await zip.generateAsync({ type: "nodebuffer" }));
  await validateDocument(docPath, "sample.docx", readFileSync(docPath).length);
  assert.match(
    (await extractDocument({ file_type: "docx" }, docPath)).segments[0].text,
    /Du lieu Word/,
  );
  const book = new ExcelJS.Workbook(),
    sheet = book.addWorksheet("Bao cao");
  sheet.addRow(["Doanh thu", 123]);
  const xlsx = join(dir, "sample.xlsx");
  await book.xlsx.writeFile(xlsx);
  await validateDocument(xlsx, "sample.xlsx", readFileSync(xlsx).length);
  const table = await extractDocument({ file_type: "xlsx" }, xlsx);
  assert.match(table.segments[0].location, /Bao cao/);
  assert.match(table.segments[0].text, /B1: 123/);
  const canvas = createCanvas(80, 40),
    png = join(dir, "sample.png");
  await (
    await import("node:fs/promises")
  ).writeFile(png, canvas.toBuffer("image/png"));
  const image = await extractDocument({ file_type: "png" }, png, {
    ocr: async () => "Chữ tiếng Việt",
  });
  assert.equal(image.segments[0].text, "Chữ tiếng Việt");
});
test("từ chối loại tệp không khớp nội dung", async () => {
  const png = join(dir, "bad.png");
  await (await import("node:fs/promises")).writeFile(png, "not a png");
  await assert.rejects(validateDocument(png, "bad.png", 9), /không khớp/);
});
test("từ chối tệp quá lớn và archive có đường dẫn thoát", async () => {
  const db = dbSetup();
  try {
    const form = new FormData(),
      bytes = new Uint8Array(25 * 1024 * 1024 + 1);
    form.append("file", new File([bytes], "large.png"));
    await assert.rejects(
      receiveUpload(
        new Request("http://localhost/api/documents", {
          method: "POST",
          body: form,
          duplex: "half",
        }),
        db,
      ),
      /25 MB/,
    );
  } finally {
    db.close();
  }
  const zip = new JSZip();
  zip.file("[Content_Types].xml", "x");
  zip.file("word/document.xml", "x");
  zip.file("../outside.txt", "x");
  const path = join(dir, "unsafe.docx");
  await (
    await import("node:fs/promises")
  ).writeFile(path, await zip.generateAsync({ type: "nodebuffer" }));
  await assert.rejects(
    validateDocument(path, "unsafe.docx", readFileSync(path).length),
  );
});
test("PDF có mật khẩu báo lỗi thay vì trả dữ liệu giả", async () => {
  const path = join(dir, "locked.pdf"),
    pdf = new PDFDocument({ userPassword: "secret" }),
    out = createWriteStream(path);
  pdf.pipe(out);
  pdf.text("Private");
  pdf.end();
  await finished(out);
  await assert.rejects(
    extractDocument({ file_type: "pdf", ocr_mode: "auto" }, path),
    /password/i,
  );
});
test("PDF scan được dựng ảnh và OCR từng trang", async () => {
  const canvas = createCanvas(300, 100),
    ctx = canvas.getContext("2d");
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, 300, 100);
  ctx.fillStyle = "black";
  ctx.font = "30px sans-serif";
  ctx.fillText("TEST SCAN", 10, 55);
  const path = join(dir, "scanned.pdf"),
    pdf = new PDFDocument(),
    output = createWriteStream(path);
  pdf.pipe(output);
  pdf.image(canvas.toBuffer("image/png"), 60, 60, { width: 300 });
  pdf.end();
  await finished(output);
  let calls = 0;
  const result = await extractDocument(
    { file_type: "pdf", ocr_mode: "auto" },
    path,
    {
      ocr: async () => {
        calls++;
        return "Du lieu scan";
      },
    },
  );
  assert.equal(calls, 1);
  assert.equal(result.segments[0].location, "Trang 1");
  assert.equal(result.segments[0].text, "Du lieu scan");
});
const langs = spawnSync(
  process.env.TESSERACT_PATH || "tesseract",
  ["--list-langs"],
  { encoding: "utf8", windowsHide: true },
);
const hasOcr =
  langs.status === 0 &&
  /(^|\s)vie(\s|$)/.test(langs.stdout) &&
  /(^|\s)eng(\s|$)/.test(langs.stdout);
test("OCR thật dùng Tesseract vie+eng", { skip: !hasOcr }, async () => {
  const path = fileURLToPath(
    new URL("./fixtures/ocr-sample.png", import.meta.url),
  );
  const result = await extractDocument({ file_type: "png" }, path);
  assert.match(result.segments[0].text.toUpperCase(), /CA\s+PHE/);
});
