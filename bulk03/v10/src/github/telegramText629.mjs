export function cleanTelegramText629(message) {
  if (typeof message !== 'string') return message;

  // Preserve explicit historical and manual TEST labels.
  if (/^\s*(?:RESEARCH TEST|TEST\b)/i.test(message))
    return message;

  return message
    .replace(/^AUTOMATIC RESEARCH[^\r\n]*\r?\n/i, '')
    .replace(/^\s*Type:\s*Research only\s*$/gim, '')
    .replace(/\s*\|\s*CLOSE (?:BUY|SELL)(?=\s*\|)/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
