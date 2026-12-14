const GROUP_COLOR_HEX: Record<string, string> = {
  grey: "#bdc1c6",
  blue: "#8ab4f8",
  red: "#f28b82",
  yellow: "#fdd663",
  green: "#81c995",
  pink: "#ff8bcb",
  purple: "#c58af9",
  cyan: "#78d9ec",
  orange: "#fcad70",
};

export function getGroupColor(colorName: string): string {
  return GROUP_COLOR_HEX[colorName] || colorName;
}

export function withAlpha(color: string, alphaHex: string): string {
  return /^#[0-9a-f]{6}$/i.test(color) ? `${color}${alphaHex}` : color;
}
