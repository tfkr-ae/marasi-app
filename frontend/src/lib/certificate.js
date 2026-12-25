// Download and Copy Certificate. The connected service's proxy certificate
// comes from GET /certificate; Go saves it through the native dialog
// (SaveFileAs) or puts it on the clipboard (CopyCertToClipboard). The
// bindings are passed in, so tests run with fakes.
import { encodeBase64Text } from "./service/bytes.js";

export function createCertificateActions({ client, saveFileAs, copyCertToClipboard }) {
  const certificatePEM = async () => (await client.get("/certificate")).pem;
  return {
    /** Resolves to the saved path, or "" when the user cancelled. */
    async download() {
      const pem = await certificatePEM();
      return saveFileAs(
        "Save Proxy Certificate",
        "marasi-proxy.crt",
        "Certificate Files (*.crt)",
        "*.crt",
        encodeBase64Text(pem),
      );
    },
    /** Puts the PEM on the clipboard. */
    async copy() {
      return copyCertToClipboard(await certificatePEM());
    },
  };
}
