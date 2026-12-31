export function neutralizeFormula(text: string): string {
  if (/^\s*[=+\-@]/.test(text) || /^[\t\r]/.test(text)) {
    return `'${text}`;
  }
  return text;
}
