import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { createServer } from "vite";
import * as pdfjs from "pdfjs-dist";
import { readPdfFile } from "../src/lib/pdf-file.js";

function file(name, type, content = "%PDF-1.7\n") {
  const data = new TextEncoder().encode(content);
  return { name, type, size: data.length, arrayBuffer: async () => data.buffer };
}

test("rejects unsupported extensions and MIME types before reading", async () => {
  for (const candidate of [
    file("statement.pdf.exe", "application/pdf"),
    file("statement.csv", "text/csv"),
    file("statement.pdf", "image/jpeg"),
    file("statement.pdf", "")
  ]) {
    await assert.rejects(readPdfFile(candidate, () => {
      throw new Error("should not parse");
    }), /Only PDF documents are supported/);
  }
  await assert.rejects(
    readPdfFile({ name: "large.pdf", type: "application/pdf", size: 12 * 1024 * 1024 + 1 }, () => {}),
    /12 MB or smaller/
  );
});

test("checks PDF contents and distinguishes corrupt and password-protected PDFs", async () => {
  await assert.rejects(readPdfFile(file("statement.pdf", "application/pdf", "not a PDF"), () => {
    throw new Error("should not parse");
  }), /The uploaded PDF cannot be read/);
  await assert.rejects(readPdfFile(file("statement.pdf", "application/pdf"), () => {
    const error = new Error("bad PDF");
    error.name = "InvalidPDFException";
    throw error;
  }), /The uploaded PDF cannot be read/);
  await assert.rejects(readPdfFile(file("statement.pdf", "application/pdf"), () => {
    const error = new Error("password required");
    error.name = "PasswordException";
    throw error;
  }), /Enter its PDF password/);
  await assert.rejects(readPdfFile(file("statement.pdf", "application/pdf"), () => {
    const error = new Error("incorrect password");
    error.name = "PasswordException";
    throw error;
  }, "wrong-password"), /PDF password is incorrect/);
  const result = await readPdfFile(file("statement.PDF", "application/pdf"), async () => "Statement");
  assert.equal(result.text, "Statement");
});

test("opens and parses a synthetic encrypted statement only with its correct password", async () => {
  const encoded = await readFile(new URL("./fixtures/synthetic-protected.pdf.base64", import.meta.url), "utf8");
  const content = Buffer.from(encoded.trim(), "base64");
  const pdfFile = {
    name: "synthetic.pdf",
    type: "application/pdf",
    size: content.length,
    arrayBuffer: async () => Uint8Array.from(content).buffer
  };
  const server = await createServer({ server: { middlewareMode: true }, appType: "custom" });
  const originalWorker = pdfjs.GlobalWorkerOptions.workerSrc;
  try {
    const { readPdfDocument } = await server.ssrLoadModule("/src/lib/pdf-file.js");
    const { parsePdfStatement } = await server.ssrLoadModule("/src/lib/pdf-statement.js");
    pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(resolve("node_modules/pdfjs-dist/build/pdf.worker.min.mjs")).href;
    await assert.rejects(readPdfDocument(pdfFile), /Enter its PDF password/);
    await assert.rejects(readPdfDocument(pdfFile, "wrong"), /PDF password is incorrect/);
    const pdf = await readPdfDocument(pdfFile, "synthetic-password");
    assert.match(pdf.text, /SYNTHETIC TEST/);
    const parsed = await parsePdfStatement(pdf.data, "synthetic-password");
    assert.equal(parsed.transactions[0].amount, 100);
    assert.equal(parsed.transactions[0].description, "SYNTHETIC TEST");
  } finally {
    pdfjs.GlobalWorkerOptions.workerSrc = originalWorker;
    await server.close();
  }
});
