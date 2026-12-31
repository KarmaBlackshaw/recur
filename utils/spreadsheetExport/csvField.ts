export function csvField(text: string): string {
  if (/["\r\n,]/.test(text)) {
    return `"${text.replaceAll('"', '""')}"`;
  }
  return text;
}
