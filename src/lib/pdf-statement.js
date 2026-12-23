import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { parseStatementDate, parseStatementRows } from "./statement-parser.js";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const headerTypes = [
  ["value_date", /\bvalue (date|dt)\b/i],
  ["description", /\b(narration|particulars|description|remarks|details)\b/i],
  ["reference", /\b(reference|ref no|cheque|chq)\b/i],
  ["date", /\b(date|transaction date|txn date|tran date)\b/i],
  ["debit", /\b(withdrawal|debit)\b/i],
  ["credit", /\b(deposit|credit)\b/i],
  ["balance", /\bbalance\b/i]
];

function joinHeaderFragments(items) {
  const fragments = [];
  for (const item of [...items].sort((left, right) => left.x - right.x)) {
    const previous = fragments[fragments.length - 1];
    const gap = previous ? item.x - (previous.x + previous.width) : Infinity;
    if (previous && gap <= 3) {
      previous.text += item.text;
      previous.width = item.x + item.width - previous.x;
    } else {
      fragments.push({ ...item });
    }
  }
  return fragments;
}

function groupItemsIntoLines(items) {
  const positioned = items
    .filter((item) => typeof item.str === "string" && item.str.trim())
    .map((item) => ({
      text: item.str.trim(),
      x: Number(item.transform?.[4] || 0),
      y: Number(item.transform?.[5] || 0),
      width: Number(item.width || 0)
    }))
    .sort((left, right) => right.y - left.y || left.x - right.x);

  const lines = [];
  for (const item of positioned) {
    let line = lines[lines.length - 1];
    if (!line || Math.abs(line.y - item.y) > 2.5) {
      line = { y: item.y, items: [] };
      lines.push(line);
    }
    line.items.push(item);
  }
  return lines;
}

function findColumnHeader(lines) {
  for (let index = 0; index < lines.length; index += 1) {
    const columns = {};
    const headerLines = lines
      .slice(index, index + 3)
      .filter((line) => Math.abs(line.y - lines[index].y) <= 14);
    let lastHeaderIndex = index;
    for (const line of headerLines) {
      for (const item of joinHeaderFragments(line.items)) {
        const type = headerTypes.find(([, pattern]) => pattern.test(item.text))?.[0];
        if (type && columns[type] == null) {
          columns[type] = item.x + item.width / 2;
          lastHeaderIndex = Math.max(lastHeaderIndex, lines.indexOf(line));
        }
      }
    }
    if (columns.date != null && columns.debit != null && columns.credit != null) {
      return { index: lastHeaderIndex, columns };
    }
  }
  return null;
}

function readCellNearColumn(items, center, columns, excluded = new Set()) {
  if (center == null) return "";
  const neighborDistance = Object.values(columns)
    .filter((column) => column !== center)
    .reduce((nearest, column) => Math.min(nearest, Math.abs(column - center)), Infinity);
  const maxDistance = Number.isFinite(neighborDistance) ? Math.min(90, neighborDistance / 2 + 12) : 90;
  const candidate = items
    .filter((item) => !excluded.has(item) && parseMoneyCellText(item.text))
    .sort((left, right) => (
      Math.abs(left.x + left.width / 2 - center) - Math.abs(right.x + right.width / 2 - center)
    ))[0];
  if (!candidate || Math.abs(candidate.x + candidate.width / 2 - center) > maxDistance) return "";
  excluded.add(candidate);
  return candidate.text;
}

function parseMoneyCellText(value) {
  const cleaned = String(value || "").replace(/[₹,]/g, "").trim();
  return /^-?\(?\d+(?:\.\d{1,2})?\)?-?$/.test(cleaned);
}

function pdfRowsForPage(lines, header) {
  const headers = ["Date", "Narration", "Reference", "Withdrawal", "Deposit"];
  const rows = [];
  const descriptionCenter = header.columns.description;
  const descriptionBounds = descriptionCenter == null
    ? null
    : Object.values(header.columns)
      .filter((center) => center !== descriptionCenter)
      .sort((left, right) => left - right)
      .reduce((bounds, center) => {
        if (center < descriptionCenter && center > bounds.left) bounds.left = center;
        if (center > descriptionCenter && center < bounds.right) bounds.right = center;
        return bounds;
      }, { left: -Infinity, right: Infinity });
  const firstTransactionLine = header.index + 1;
  const transactionLineIndexes = [];
  for (let index = firstTransactionLine; index < lines.length; index += 1) {
    if (lines[index].items.some((item) => parseStatementDate(item.text))) transactionLineIndexes.push(index);
  }

  for (let index = 0; index < transactionLineIndexes.length; index += 1) {
    const lineIndex = transactionLineIndexes[index];
    const line = lines[lineIndex];
    const rowEnd = transactionLineIndexes[index + 1] ?? lines.length;
    const rowItems = lines.slice(lineIndex, rowEnd).flatMap((rowLine) => rowLine.items);
    const dateItem = line.items.find((item) => parseStatementDate(item.text));

    const excluded = new Set([dateItem]);
    const withdrawal = readCellNearColumn(line.items, header.columns.debit, header.columns, excluded);
    const deposit = readCellNearColumn(line.items, header.columns.credit, header.columns, excluded);
    const descriptionStart = descriptionBounds
      ? descriptionBounds.left + 12
      : header.columns.date - 15;
    const descriptionEnd = descriptionBounds
      ? descriptionBounds.right - 12
      : header.columns.reference
        ? header.columns.reference - 16
        : header.columns.value_date
          ? header.columns.value_date - 16
          : Math.min(header.columns.debit, header.columns.credit) - 10;
    const descriptionItems = rowItems
      .filter((item) => (
        !excluded.has(item)
        && item.x > descriptionStart
        && item.x < descriptionEnd
        && !parseMoneyCellText(item.text)
        && !parseStatementDate(item.text)
      ))
      .sort((left, right) => left.x - right.x);
    const description = descriptionItems.map((item) => item.text).join(" ").trim();
    if (!description || (!withdrawal && !deposit)) continue;

    const referenceItem = header.columns.reference == null
      ? null
      : rowItems
        .filter((item) => !excluded.has(item) && Math.abs(item.x + item.width / 2 - header.columns.reference) <= 65)
        .sort((left, right) => Math.abs(left.x - header.columns.reference) - Math.abs(right.x - header.columns.reference))[0];
    if (referenceItem) excluded.add(referenceItem);
    rows.push([dateItem.text, description, referenceItem?.text || "", withdrawal, deposit]);
  }
  return { headers, rows };
}

export async function extractPdfText(data, password = "") {
  const task = pdfjsLib.getDocument({ data: new Uint8Array(data), password, stopAtErrors: true });
  try {
    const document = await task.promise;
    const pages = [];
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      pages.push(groupItemsIntoLines(content.items)
        .map((line) => line.items.sort((left, right) => left.x - right.x).map((item) => item.text).join(" "))
        .join("\n"));
    }
    return pages.join("\n");
  } finally {
    await task.destroy();
  }
}

export async function parsePdfStatement(data, password = "") {
  const task = pdfjsLib.getDocument({ data: new Uint8Array(data), password, stopAtErrors: true });
  try {
    const document = await task.promise;
    const transactions = [];
    let skippedRows = 0;
    let foundTable = false;
    let lastColumns = null;

    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      const lines = groupItemsIntoLines(content.items);
      const detectedHeader = findColumnHeader(lines);
      if (detectedHeader) lastColumns = detectedHeader.columns;
      const header = detectedHeader || (lastColumns ? { index: -1, columns: lastColumns } : null);
      if (!header) continue;
      foundTable = true;
      const pageRows = pdfRowsForPage(lines, header);
      if (!pageRows.rows.length) continue;
      const parsed = parseStatementRows(pageRows.headers, pageRows.rows);
      transactions.push(...parsed.transactions);
      skippedRows += parsed.skippedRows;
    }

    if (!foundTable) {
      throw new Error("This PDF has no readable transaction table. Upload a bank-generated text PDF. Scanned/image-only PDFs aren't supported.");
    }
    if (!transactions.length) throw new Error("I found the PDF table, but couldn't read its transaction rows. Upload a readable bank-generated PDF and try again.");
    return { transactions, skippedRows };
  } finally {
    await task.destroy();
  }
}
