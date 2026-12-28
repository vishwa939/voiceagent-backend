const WORD_TO_DIGIT = {
  zero: "0",
  oh: "0",
  o: "0",
  one: "1",
  won: "1",
  ek: "1",
  two: "2",
  to: "2",
  too: "2",
  do: "2",
  three: "3",
  teen: "3",
  four: "4",
  for: "4",
  char: "4",
  chaar: "4",
  five: "5",
  paanch: "5",
  panch: "5",
  six: "6",
  chhe: "6",
  che: "6",
  seven: "7",
  saat: "7",
  eight: "8",
  aath: "8",
  nine: "9",
  nau: "9",
};

const replaceWordDigits = (text) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .map((token) => (WORD_TO_DIGIT[token] !== undefined ? WORD_TO_DIGIT[token] : token))
    .join("");

export const normalizeOrderId = (rawInput) => {
  if (!rawInput || typeof rawInput !== "string") return "";

  const cleaned = rawInput.trim().toUpperCase();

  // Direct match like ORD-103, ORD 103, ORD103
  const directMatch = cleaned.match(/ORD[\s-]*(\d{1,5})/);
  if (directMatch) {
    return `ORD-${directMatch[1]}`;
  }

  // Spoken words like "O R D one zero three" or "order 103"
  const collapsed = replaceWordDigits(rawInput);
  const digitsMatch = collapsed.match(/(\d{3,5})/);
  if (digitsMatch) {
    return `ORD-${digitsMatch[1]}`;
  }

  return cleaned.replace(/\s+/g, "-");
};

export const normalizePhoneLast4 = (rawInput) => {
  if (rawInput === null || rawInput === undefined) return "";
  const str = String(rawInput).trim();
  const digitsOnly = str.replace(/\D/g, "");
  if (digitsOnly.length >= 4) {
    return digitsOnly.slice(-4);
  }

  const fromWords = replaceWordDigits(str).replace(/\D/g, "");
  if (fromWords.length >= 4) {
    return fromWords.slice(-4);
  }

  return fromWords || digitsOnly;
};
