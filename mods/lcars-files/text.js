// Keep a file the way it was written.

export const indent = (text) => {
  if (/^\t/m.test(text)) return { hard_tabs: true, tab_size: 4 };
  const first = /^( +)\S/m.exec(text)?.[1].length;
  return { tab_size: first >= 4 ? 4 : 2 };
};

// Lines typed into a CRLF file end in CRLF too.
export const sameEndings = (text, original) => (original.includes("\r\n") ? text.replace(/\r?\n/g, "\r\n") : text);
