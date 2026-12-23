const invalidFileType = "Only PDF documents are supported. Please upload a PDF statement or passbook.";
const invalidPdf = "The uploaded PDF cannot be read. Please upload a valid PDF file.";
const passwordProtectedPdf = "This PDF is password protected. Enter its PDF password and try again.";
const incorrectPdfPassword = "The PDF password is incorrect. Please check it and try again.";
const maxPdfSize = 12 * 1024 * 1024;

export async function readPdfFile(file, extractText, password = "") {
  if (!file || typeof file.name !== "string"
    || !/\.pdf$/i.test(file.name)
    || String(file.type || "").toLowerCase() !== "application/pdf") {
    throw new Error(invalidFileType);
  }
  if (file.size > maxPdfSize) throw new Error("PDF documents must be 12 MB or smaller.");

  const data = await file.arrayBuffer();
  const bytes = new Uint8Array(data);
  const header = new TextDecoder("ascii").decode(bytes.subarray(0, 1024));
  if (!header.includes("%PDF-")) throw new Error(invalidPdf);

  let text;
  try {
    text = await extractText(data.slice(0));
  } catch (error) {
    if (error?.name === "PasswordException") {
      throw new Error(password ? incorrectPdfPassword : passwordProtectedPdf);
    }
    if (["InvalidPDFException", "FormatError", "UnknownErrorException"].includes(error?.name)) {
      throw new Error(invalidPdf, { cause: error });
    }
    throw error;
  }
  return { data, text };
}

export async function readPdfDocument(file, password = "") {
  const document = await readPdfFile(file, async (data) => {
    const { extractPdfText } = await import("./pdf-statement.js");
    return extractPdfText(data, password);
  }, password);
  if (!globalThis.crypto?.subtle) {
    throw new Error("Document import requires a secure browser connection (HTTPS or localhost).");
  }
  const digest = await crypto.subtle.digest("SHA-256", document.data);
  return {
    ...document,
    hash: Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")
  };
}
