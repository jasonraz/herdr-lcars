// Text typed and not sent yet, kept so it is there when you come back (until Herdr quits).

export const draft = (key) => window.sessionStorage.getItem(`draft ${key}`) ?? "";
export const keepDraft = (key, value) => window.sessionStorage.setItem(`draft ${key}`, value);
