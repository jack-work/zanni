const nodeOnly = (): never => {
  throw new Error("the tree generator's file steps run under node, not in the page");
};

export const chmodSync = nodeOnly;
export const cpSync = nodeOnly;
export const mkdirSync = nodeOnly;
export const readdirSync = nodeOnly;
export const readFileSync = nodeOnly;
export const statSync = nodeOnly;
export const writeFileSync = nodeOnly;
export const join = nodeOnly;
export const parseArgs = nodeOnly;
