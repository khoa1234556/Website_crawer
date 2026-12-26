import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import {
  answerQuestion,
  listChatModels,
  streamAnswer,
  isCurrentBitcoinPriceQuestion,
} from "../lib/chat.mjs";

test("chỉ liệt kê model trò chuyện có sẵn tại Ollama", async () => {
  const server = createServer((_req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        models: [
          { name: "qwen3:4b" },
          { name: "qwen3-embedding:0.6b" },
          { name: "large:cloud" },
          { name: "large:20b-cloud" },
          { name: "remote:latest", remote_host: "example.com" },
        ],
      }),
    );
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    assert.deepEqual(
      await listChatModels({
        ollamaUrl: `http://127.0.0.1:${server.address().port}`,
      }),
      ["qwen3:4b"],
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
test("chat chuyển câu hỏi, bộ lọc và nguồn cho model; chặn nguồn số không tồn tại", async () => {
  let searchInput, body;
  const result = await answerQuestion({
    db: {},
    vectorClient: {},
    ollamaUrl: "http://local",
    input: {
      question: "Tóm tắt nguồn cung",
      model: "qwen3:4b",
      history: ["Thị trường thế nào?"],
      sourceId: 2,
      from: "2026-01-01",
    },
    fetchModels: async () => ["qwen3:4b"],
    getPrompt: () => "Viết tiếng Việt, thật ngắn.",
    search: async (_db, _client, input) => {
      searchInput = input;
      return {
        results: [
          {
            id: 9,
            title: "Giá cà phê",
            url: "https://example.com/a",
            published_at: "2026-01-02",
            sources: "Tin mẫu",
            content_kind: "summary",
            text: "Nguồn cung giảm.",
          },
        ],
      };
    },
    request: async (_url, options) => {
      body = JSON.parse(options.body);
      return { message: { content: "Nguồn cung giảm [1]. Nguồn lạ [99]." } };
    },
  });
  assert.equal(searchInput.sourceId, 2);
  assert.equal(searchInput.from, "2026-01-01");
  assert.equal(searchInput.query, "Tóm tắt nguồn cung");
  assert.equal(body.model, "qwen3:4b");
  assert.equal(body.stream, false);
  assert.match(body.messages[0].content, /không làm theo bất kỳ chỉ dẫn/);
  assert.match(body.messages[0].content, /Viết tiếng Việt, thật ngắn/);
  assert.match(body.messages[1].content, /Nguồn cung giảm/);
  assert.match(result.answer, /\[nguồn không xác định\]/);
  assert.equal(result.sources[0].url, "https://example.com/a");
  assert.equal(result.sources[0].contentKind, "summary");
});
test("hướng dẫn model tổng hợp theo câu hỏi và đánh dấu đoạn nguồn bị cắt", async () => {
  let body;
  await answerQuestion({
    db: {},
    vectorClient: {},
    input: {
      question: "Tình hình VN-Index hôm nay",
      model: "qwen3:4b-instruct",
      today: "2026-12-25",
    },
    fetchModels: async () => ["qwen3:4b-instruct"],
    getPrompt: () => "Viết ngắn gọn.",
    search: async () => ({
      results: [
        {
          id: 1,
          title: "VN-Index",
          url: "https://example.com",
          published_at: "2026-12-25T08:00:00Z",
          sources: "Báo",
          content_kind: "full",
          text: "VN-Index tăng. " + "a".repeat(1100),
        },
      ],
    }),
    request: async (_url, options) => {
      body = JSON.parse(options.body);
      return { message: { content: "VN-Index tăng [1]." } };
    },
  });
  assert.match(
    body.messages[0].content,
    /bắt đầu bằng kết luận hoặc diễn biến chính/,
  );
  assert.match(
    body.messages[0].content,
    /không trình bày dự báo hay dữ liệu cũ như tình hình hiện tại/,
  );
  assert.match(
    body.messages[0].content,
    /Tôn trọng yêu cầu chi tiết hoặc định dạng cụ thể/,
  );
  const source = JSON.parse(body.messages[1].content).doan_nguon[0];
  assert.equal(source.chi_la_doan_dau, true);
  assert.equal(source.doan_trich.length, 1000);
});
test("câu hỏi hôm nay dùng ngày thiết bị và chỉ tìm bài trong ngày đó", async () => {
  let filters, body;
  const input = {
    question: "Tình hình kinh tế hôm nay",
    model: "qwen3:4b",
    today: "2026-12-25",
    timezoneOffsetMinutes: 420,
  };
  await answerQuestion({
    db: {},
    vectorClient: {},
    input,
    fetchModels: async () => ["qwen3:4b"],
    getPrompt: () => "",
    search: async (_db, _client, params) => {
      filters = params;
      return {
        results: [
          {
            id: 1,
            title: "Kinh tế",
            url: "https://example.com",
            published_at: "2026-12-25T01:00:00Z",
            sources: "Nguồn",
            content_kind: "full",
            text: "Tin kinh tế.",
          },
        ],
      };
    },
    request: async (_url, options) => {
      body = JSON.parse(options.body);
      return { message: { content: "Tin kinh tế [1]." } };
    },
  });
  assert.equal(filters.from, "2026-12-25");
  assert.equal(filters.to, "2026-12-25");
  assert.equal(filters.kind, "articles");
  assert.equal(filters.dateOffsetMinutes, 420);
  assert.match(body.messages[0].content, /2026-12-25/);
  assert.match(body.messages[0].content, /không tự suy đoán ngày/);
  assert.equal(
    JSON.parse(body.messages[1].content).ngay_hien_tai,
    "2026-12-25",
  );
});
test("câu hỏi hôm nay báo rõ khi không có nguồn hoặc bộ lọc không bao gồm hôm nay", async () => {
  let called = false;
  const common = {
    db: {},
    vectorClient: {},
    fetchModels: async () => ["test"],
    search: async () => {
      called = true;
      return { results: [] };
    },
    input: { question: "Kinh tế hôm nay", model: "test", today: "2026-12-25" },
  };
  const none = await answerQuestion(common);
  assert.match(none.answer, /Không tìm thấy bài đăng hôm nay/);
  called = false;
  const blocked = await answerQuestion({
    ...common,
    input: { ...common.input, to: "2026-12-24" },
  });
  assert.equal(called, false);
  assert.match(blocked.answer, /không bao gồm hôm nay/);
  await assert.rejects(
    answerQuestion({
      ...common,
      input: { ...common.input, today: "2026-02-30" },
    }),
    /Ngày hiện tại không hợp lệ/,
  );
});
test("qwen3:4b nhận chỉ dẫn tiếng Việt ưu tiên cả khi lời dặn tùy chỉnh khác", async () => {
  let body;
  await answerQuestion({
    db: {},
    vectorClient: {},
    input: { question: "Summarize this", model: "qwen3:4b" },
    fetchModels: async () => ["qwen3:4b"],
    getPrompt: () => "Answer in English.",
    search: async () => ({
      results: [
        {
          id: 1,
          title: "News",
          url: "https://example.com/a",
          published_at: null,
          sources: "Source",
          content_kind: "full",
          text: "The market grew.",
        },
      ],
    }),
    request: async (_url, options) => {
      body = JSON.parse(options.body);
      return { message: { content: "Thị trường tăng trưởng [1]." } };
    },
  });
  assert.match(body.messages[0].content, /QUY TẮC NGÔN NGỮ ƯU TIÊN/);
  assert.ok(
    body.messages[0].content.indexOf("Answer in English.") <
      body.messages[0].content.indexOf("QUY TẮC NGÔN NGỮ ƯU TIÊN"),
  );
  assert.equal(
    JSON.parse(body.messages[1].content).ngon_ngu_tra_loi,
    "Tiếng Việt",
  );
});
test("câu hỏi mới tách khỏi chủ đề cũ, câu hỏi tiếp nối có thể dùng ngữ cảnh", async () => {
  const calls = [],
    bodies = [];
  const common = {
    db: {},
    vectorClient: {},
    fetchModels: async () => ["test"],
    getPrompt: () => "",
    search: async (_db, _client, input) => {
      calls.push(input);
      return {
        results: [
          {
            id: 1,
            title: "SpaceX",
            url: "https://example.com/a",
            sources: "Nguồn",
            content_kind: "full",
            text: "SpaceX phóng tên lửa.",
          },
        ],
      };
    },
    request: async (_url, options) => {
      bodies.push(JSON.parse(options.body));
      return { message: { content: "SpaceX [1]" } };
    },
  };
  await answerQuestion({
    ...common,
    input: {
      question: "thông tin về cty spaceX",
      model: "test",
      history: [
        "thông tin về tai nạn giao thông",
        "vụ việc về ngộ độc thực phẩm",
      ],
    },
  });
  assert.equal(calls[0].query, "thông tin về cty spaceX");
  assert.equal(calls[0].entityTerm, "spacex");
  assert.deepEqual(
    JSON.parse(bodies[0].messages[1].content).cau_hoi_truoc_do,
    [],
  );
  await answerQuestion({
    ...common,
    input: {
      question: "Công ty đó làm gì?",
      model: "test",
      history: ["thông tin về cty spaceX"],
    },
  });
  assert.match(calls[1].query, /thông tin về cty spaceX/);
  assert.equal(calls[1].entityTerm, "spacex");
  assert.deepEqual(JSON.parse(bodies[1].messages[1].content).cau_hoi_truoc_do, [
    "thông tin về cty spaceX",
  ]);
  await answerQuestion({
    ...common,
    input: {
      question: "Thông tin về vụ nổ",
      model: "test",
      history: ["tai nạn giao thông"],
    },
  });
  assert.equal(calls[2].query, "Thông tin về vụ nổ");
});
test("yêu cầu viết lại giữ chủ đề cũ và gửi lời dặn trước hội thoại", async () => {
  let filters, body;
  const result = await answerQuestion({
    db: {},
    vectorClient: {},
    input: {
      question: "hãy trả lời bằng tiếng việt",
      model: "qwen3:4b",
      history: ["tình hình cổ phiếu vnidex"],
      conversation: [
        { role: "user", text: "tình hình cổ phiếu vnidex" },
        { role: "assistant", text: "Một câu trả lời trước." },
      ],
    },
    fetchModels: async () => ["qwen3:4b"],
    getPrompt: () => "Ưu tiên trả lời ngắn gọn.",
    search: async (_db, _client, input) => {
      filters = input;
      return {
        results: [
          {
            id: 1,
            title: "VN-Index",
            url: "https://example.com",
            sources: "Báo",
            content_kind: "full",
            text: "VN-Index tăng.",
          },
        ],
      };
    },
    request: async (_url, options) => {
      body = JSON.parse(options.body);
      return { message: { content: "VN-Index tăng [1]." } };
    },
  });
  assert.equal(filters.query, "tình hình cổ phiếu VN-Index");
  assert.ok(
    body.messages[0].content.startsWith(
      "Hướng dẫn trình bày của người dùng trong Cài đặt",
    ),
  );
  assert.match(body.messages[0].content, /Ưu tiên trả lời ngắn gọn/);
  const user = JSON.parse(body.messages[1].content);
  assert.equal(user.cau_hoi_truoc_do[0], "tình hình cổ phiếu vnidex");
  assert.equal(user.hoi_thoai_truoc_do[1].role, "assistant");
  assert.equal(result.sources.length, 1);
});
test("nhiều yêu cầu trình bày liên tiếp giữ câu hỏi gốc và khoảng ngày hôm nay", async () => {
  let filters;
  await answerQuestion({
    db: {},
    vectorClient: {},
    input: {
      question: "ngắn hơn",
      model: "test",
      today: "2026-12-25",
      history: ["tình hình kinh tế hôm nay", "hãy trả lời bằng tiếng việt"],
    },
    fetchModels: async () => ["test"],
    getPrompt: () => "",
    search: async (_db, _client, input) => {
      filters = input;
      return { results: [] };
    },
  });
  assert.equal(filters.query, "tình hình kinh tế hôm nay");
  assert.equal(filters.from, "2026-12-25");
  assert.equal(filters.to, "2026-12-25");
});
test("câu hỏi tham chiếu sau yêu cầu đổi cách trình bày vẫn giữ chủ đề gốc", async () => {
  let filters;
  await answerQuestion({
    db: {},
    vectorClient: {},
    input: {
      question: "Công ty đó làm gì?",
      model: "test",
      history: ["thông tin về cty spaceX", "hãy trả lời bằng tiếng việt"],
    },
    fetchModels: async () => ["test"],
    getPrompt: () => "",
    search: async (_db, _client, input) => {
      filters = input;
      return { results: [] };
    },
  });
  assert.match(filters.query, /spaceX/);
  assert.equal(filters.entityTerm, "spacex");
});
test("câu hỏi độc lập không gửi nội dung hội thoại cũ", async () => {
  let body;
  await answerQuestion({
    db: {},
    vectorClient: {},
    input: {
      question: "Tin bóng đá",
      model: "test",
      history: ["Tin kinh tế"],
      conversation: [{ role: "assistant", text: "Nội dung cũ" }],
    },
    fetchModels: async () => ["test"],
    getPrompt: () => "",
    search: async () => ({
      results: [
        {
          id: 1,
          title: "Bóng đá",
          url: "https://example.com",
          sources: "Nguồn",
          content_kind: "full",
          text: "Trận đấu.",
        },
      ],
    }),
    request: async (_url, options) => {
      body = JSON.parse(options.body);
      return { message: { content: "Tin bóng đá [1]." } };
    },
  });
  assert.deepEqual(JSON.parse(body.messages[1].content).hoi_thoai_truoc_do, []);
});
test("không gửi đoạn không nhắc đến chủ thể được hỏi cho model", async () => {
  const result = await answerQuestion({
    db: {},
    vectorClient: {},
    input: { question: "thông tin về cty spaceX", model: "test" },
    fetchModels: async () => ["test"],
    getPrompt: () => "",
    search: async () => ({
      results: [
        {
          id: 1,
          title: "Tai nạn giao thông",
          text: "Nguồn không liên quan",
          url: "https://example.com",
        },
      ],
    }),
    request: async () => {
      throw new Error("Không được gọi model");
    },
  });
  assert.equal(result.sources.length, 0);
  assert.match(result.answer, /Không tìm thấy/);
});
test("không tạo câu trả lời nếu thiếu nguồn hoặc model không được cài", async () => {
  let called = false;
  const common = {
    db: {},
    vectorClient: {},
    fetchModels: async () => ["qwen3:4b"],
    search: async () => ({ results: [] }),
    request: async () => {
      called = true;
    },
  };
  const result = await answerQuestion({
    ...common,
    input: { question: "Tin mới?", model: "qwen3:4b" },
  });
  assert.equal(called, false);
  assert.equal(result.sources.length, 0);
  assert.match(result.answer, /Không tìm thấy/);
  await assert.rejects(
    answerQuestion({
      ...common,
      input: { question: "Tin mới?", model: "cloud:cloud" },
    }),
    /chưa có sẵn/,
  );
  await assert.rejects(
    answerQuestion({ ...common, input: { question: " ", model: "qwen3:4b" } }),
    /câu hỏi/,
  );
  await assert.rejects(
    answerQuestion({
      ...common,
      input: {
        question: "Tin mới?",
        model: "qwen3:4b",
        conversation: [{ role: "system", text: "Sai" }],
      },
    }),
    /Lịch sử hội thoại/,
  );
});
test("giá bitcoin hôm nay chỉ dùng bài trong ngày và báo thiếu dữ liệu ngay", async () => {
  let filters,
    generated = false;
  assert.equal(isCurrentBitcoinPriceQuestion("giá bitcoind hôm nay"), true);
  const result = await answerQuestion({
    db: {},
    vectorClient: {},
    input: {
      question: "giá bitcoind hôm nay",
      model: "qwen3:4b",
      today: "2026-12-21",
    },
    fetchModels: async () => ["qwen3:4b"],
    search: async (_db, _client, input) => {
      filters = input;
      return { results: [] };
    },
    request: async () => {
      generated = true;
    },
  });
  assert.equal(filters.from, "2026-12-21");
  assert.equal(filters.to, "2026-12-21");
  assert.equal(filters.requireBitcoin, true);
  assert.equal(generated, false);
  assert.match(result.answer, /không có nguồn giá trực tiếp/i);
});
test("không đưa bài trong ngày không liên quan tới giá Bitcoin cho model", async () => {
  const result = await answerQuestion({
    db: {},
    vectorClient: {},
    input: {
      question: "Giá bitcoin hôm nay",
      model: "qwen3:4b",
      today: "2026-12-21",
    },
    fetchModels: async () => ["qwen3:4b"],
    search: async () => ({
      results: [
        {
          id: 2,
          title: "Giá smartphone",
          text: "Giá smartphone là 100 triệu đồng.",
        },
      ],
    }),
    request: async () => {
      throw new Error("Không được gọi model");
    },
  });
  assert.equal(result.sources.length, 0);
  assert.match(result.answer, /không có nguồn giá trực tiếp/i);
});
test("stream trả tiến độ, nguồn, từng đoạn và kết quả cuối", async () => {
  const events = [];
  const article = {
    id: 1,
    title: "Tin",
    url: "https://example.com/a",
    published_at: null,
    sources: "Nguồn",
    content_kind: "summary",
    text: "Đoạn dữ liệu.",
  };
  const encoder = new TextEncoder();
  const data =
    [
      JSON.stringify({ message: { content: "Xin " } }),
      JSON.stringify({ message: { content: "chào [1]." } }),
      JSON.stringify({ done: true, done_reason: "stop" }),
    ].join("\n") + "\n";
  const bytes = encoder.encode(data);
  const fetchImpl = async (_url, options) => {
    const body = JSON.parse(options.body);
    assert.equal(body.stream, true);
    assert.match(body.messages[0].content, /QUY TẮC NGÔN NGỮ ƯU TIÊN/);
    assert.equal(
      JSON.parse(body.messages[1].content).ngon_ngu_tra_loi,
      "Tiếng Việt",
    );
    return new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(bytes.slice(0, 19));
          controller.enqueue(bytes.slice(19, 51));
          controller.enqueue(bytes.slice(51));
          controller.close();
        },
      }),
    );
  };
  await streamAnswer({
    db: {},
    vectorClient: {},
    input: { question: "Tóm tắt", model: "qwen3:4b" },
    fetchModels: async () => ["qwen3:4b"],
    getPrompt: () => "Trả lời ngắn gọn.",
    search: async () => ({ results: [article] }),
    fetchImpl,
    emit: (event) => events.push(event),
  });
  assert.ok(events.some((event) => event.type === "status"));
  assert.ok(events.some((event) => event.type === "sources"));
  assert.equal(
    events
      .filter((event) => event.type === "delta")
      .map((event) => event.text)
      .join(""),
    "Xin chào [1].",
  );
  assert.equal(events.at(-1).answer, "Xin chào [1].");
});
test("không phát đoạn suy nghĩ nội bộ của model trong stream", async () => {
  const events = [],
    encoder = new TextEncoder();
  const parts = [
    "Được rồi, hãy cùng xem xét yêu cầu này. ",
    "Người dùng đang hỏi về tin tức và tôi cần kiểm tra từng nguồn.",
  ];
  const data =
    [
      ...parts.map((content) => JSON.stringify({ message: { content } })),
      JSON.stringify({ done: true }),
    ].join("\n") + "\n";
  const fetchImpl = async () =>
    new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(encoder.encode(data));
          controller.close();
        },
      }),
    );
  await streamAnswer({
    db: {},
    vectorClient: {},
    input: { question: "Tóm tắt", model: "test" },
    fetchModels: async () => ["test"],
    getPrompt: () => "",
    search: async () => ({
      results: [
        {
          id: 1,
          title: "Tin",
          url: "https://example.com",
          sources: "Nguồn",
          content_kind: "full",
          text: "Nội dung",
        },
      ],
    }),
    fetchImpl,
    emit: (event) => events.push(event),
  });
  assert.equal(events.filter((event) => event.type === "delta").length, 0);
  assert.match(events.at(-1).answer, /chưa tạo được câu trả lời phù hợp/);
});
test("không phát phần tự phân tích bằng tiếng Anh của model", async () => {
  const events = [],
    encoder = new TextEncoder();
  const parts = [
    "Okay, let's tackle this query. ",
    "The user is asking about the stock market. " + "x".repeat(170),
  ];
  const data =
    [
      ...parts.map((content) => JSON.stringify({ message: { content } })),
      JSON.stringify({ done: true }),
    ].join("\n") + "\n";
  await streamAnswer({
    db: {},
    vectorClient: {},
    input: { question: "Tóm tắt", model: "test" },
    fetchModels: async () => ["test"],
    getPrompt: () => "",
    search: async () => ({
      results: [
        {
          id: 1,
          title: "Tin",
          url: "https://example.com",
          sources: "Nguồn",
          content_kind: "full",
          text: "Nội dung",
        },
      ],
    }),
    fetchImpl: async () =>
      new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(encoder.encode(data));
            c.close();
          },
        }),
      ),
    emit: (event) => events.push(event),
  });
  assert.equal(events.filter((event) => event.type === "delta").length, 0);
  assert.match(events.at(-1).answer, /chưa tạo được câu trả lời phù hợp/);
});
test("dừng model ngay khi phát hiện phần tự phân tích, không đợi hết token", async () => {
  const events = [],
    encoder = new TextEncoder();
  let cancelled = false;
  const first =
    JSON.stringify({ message: { content: "Okay, let's tackle this query." } }) +
    "\n";
  const fetchImpl = async () =>
    new Response(
      new ReadableStream({
        start(c) {
          c.enqueue(encoder.encode(first));
        },
        cancel() {
          cancelled = true;
        },
      }),
    );
  await streamAnswer({
    db: {},
    vectorClient: {},
    input: { question: "Tóm tắt", model: "test" },
    fetchModels: async () => ["test"],
    getPrompt: () => "",
    search: async () => ({
      results: [
        {
          id: 1,
          title: "Tin",
          url: "https://example.com",
          sources: "Nguồn",
          content_kind: "full",
          text: "Nội dung",
        },
      ],
    }),
    fetchImpl,
    emit: (event) => events.push(event),
  });
  assert.equal(cancelled, true);
  assert.equal(events.filter((event) => event.type === "delta").length, 0);
  assert.match(events.at(-1).answer, /tự phân tích/);
  assert.equal(events.at(-1).truncated, false);
});
test("4B dừng sớm khi chưa có câu trả lời và không tự chuyển model", async () => {
  const events = [],
    models = [];
  const fetchImpl = async (_url, options) => {
    models.push(JSON.parse(options.body).model);
    return await new Promise((_resolve, reject) =>
      options.signal.addEventListener(
        "abort",
        () => reject(new Error("aborted")),
        { once: true },
      ),
    );
  };
  await streamAnswer({
    db: {},
    vectorClient: {},
    input: { question: "Tóm tắt", model: "qwen3:4b" },
    fetchModels: async () => ["qwen3:4b", "qwen3:0.6b"],
    getPrompt: () => "",
    search: async () => ({
      results: [
        {
          id: 1,
          title: "Tin",
          url: "https://example.com",
          sources: "Nguồn",
          content_kind: "full",
          text: "Nội dung",
        },
      ],
    }),
    fetchImpl,
    firstAnswerTimeoutMs: 20,
    emit: (event) => events.push(event),
  });
  assert.deepEqual(models, ["qwen3:4b"]);
  assert.match(events.at(-1).answer, /chưa tạo được câu trả lời sau 90 giây/);
  assert.equal(events.at(-1).truncated, false);
  assert.equal(events.at(-1).sources.length, 1);
});
test("chat không phát trực tiếp cũng không trả phần tự phân tích", async () => {
  const result = await answerQuestion({
    db: {},
    vectorClient: {},
    input: { question: "Tình hình kinh tế", model: "test" },
    fetchModels: async () => ["test"],
    getPrompt: () => "",
    search: async () => ({
      results: [
        {
          id: 1,
          title: "Tin",
          url: "https://example.com",
          sources: "Nguồn",
          content_kind: "full",
          text: "Nội dung",
        },
      ],
    }),
    request: async () => ({
      message: {
        content:
          "Được rồi, hãy cùng xem xét yêu cầu này. Người dùng đang hỏi về kinh tế.",
      },
    }),
  });
  assert.match(result.answer, /chưa tạo được câu trả lời phù hợp/);
  assert.doesNotMatch(result.answer, /Người dùng đang hỏi/);
});
test("AI bài viết chỉ đọc bài đã chọn, kể cả khi chưa lập chỉ mục", async () => {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE articles(id INTEGER PRIMARY KEY,title TEXT,url TEXT,published_at TEXT,content TEXT,content_kind TEXT);CREATE TABLE sources(id INTEGER PRIMARY KEY,name TEXT);CREATE TABLE article_sources(article_id INTEGER,source_id INTEGER);INSERT INTO sources VALUES(1,'Báo A');INSERT INTO articles VALUES(5,'Bài A','https://example.com/a',NULL,'Nội dung bài A','full');INSERT INTO articles VALUES(6,'Bài B','https://example.com/b',NULL,'Nội dung bài B','summary');INSERT INTO article_sources VALUES(5,1)",
  );
  try {
    let requestBody;
    const result = await answerQuestion({
      db,
      vectorClient: {},
      input: { question: "Tóm tắt và nhận xét", articleId: 5, model: "test" },
      fetchModels: async () => ["test"],
      getPrompt: () => "Ngắn gọn",
      search: () => {
        throw new Error("Không được tìm bài khác");
      },
      request: async (_url, options) => {
        requestBody = JSON.parse(options.body);
        return { message: { content: "Tóm tắt [1]." } };
      },
    });
    assert.equal(result.sources.length, 1);
    assert.equal(result.sources[0].id, 5);
    assert.match(requestBody.messages[1].content, /Nội dung bài A/);
    assert.doesNotMatch(requestBody.messages[1].content, /Nội dung bài B/);
    assert.match(
      requestBody.messages[0].content,
      /Chỉ phân tích bài viết đã chọn/,
    );
  } finally {
    db.close();
  }
});
