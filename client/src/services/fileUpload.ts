// Read a File into a base64 data URL. Used to store small booking documents
// (flight ticket, hotel confirmation) inline on the trip so they're available
// offline on travel day — same approach chat attachments use.
export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
