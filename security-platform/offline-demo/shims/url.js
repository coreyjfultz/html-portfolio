export const fileURLToPath = u => decodeURIComponent(new URL(String(u)).pathname);
export const pathToFileURL = p => new URL(`file://${p}`);
const U = globalThis.URL, USP = globalThis.URLSearchParams;
export { U as URL, USP as URLSearchParams };
export default { fileURLToPath, pathToFileURL, URL: U, URLSearchParams: USP };
