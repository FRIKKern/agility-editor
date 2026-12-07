// Neutral skin from the pinned BarkUI tokens.css. Each pair is light/dark, converted to 8-bit sRGB.
const tokens = {
  '--bark-sunken-background': [0xf6f6f6, 0x010101],
  '--bark-raised-background': [0xfcfcfc, 0x191919],
  '--bark-raised-depth-2': [0xffffff, 0x2f2f2f],
  '--bark-base-background': [0xffffff, 0x0a0a0a],
  '--bark-base-foreground': [0x0a0a0a, 0xf2f2f2],
  '--bark-base-muted-foreground': [0x696969, 0x9a9a9a],
  '--bark-base-border': [0xe0e0e0, 0x141414],
  '--bark-base-input': [0x717171, 0x828282],
  '--bark-base-ring-border': [0x0a0a0a, 0xf2f2f2],
  '--bark-base-selected': [0xeaeaea, 0x0e0e0e],
  '--bark-base-info-text': [0x0055d8, 0x4f92ff],
  '--bark-base-info-soft': [0xecf4ff, 0x061632],
  '--bark-base-success-text': [0x0c6d32, 0x45c474],
  '--bark-base-danger-text': [0xb42222, 0xf36464],
};

/** @param {keyof typeof tokens} token @param {'light' | 'dark'} scheme */
export function terminalToken(token, scheme) {
  return tokens[token][scheme === 'light' ? 0 : 1];
}
