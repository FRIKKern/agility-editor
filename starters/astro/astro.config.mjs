// The starter draws pages with the editor's own renderer in ../../src, outside this site's folder.
export default { vite: { server: { fs: { allow: ['../..'] } } } };
