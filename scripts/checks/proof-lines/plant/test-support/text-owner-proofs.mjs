export const CASES = new Map([['a case', {}]]);
const proof = (name, file, find) => ({ name, broken: { files: [[file, find, '']] } });
export const PROOFS = [proof('a case', 'one.js', 'right();'), proof('a case', 'one.js', 'gone();'),
  proof('a case', 'one.js', 'twice();'), proof('a case', 'two.js', 'one();'),
  { name: 'a case with another name', broken: {} }];
