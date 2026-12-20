/** Upload admission only; rendering and downloading never debit the wallet. */
export const VIDEO_PRICE_CENTS = 100;

export async function preparePaidUpload(
  file: File,
  reference: string,
  prepare: (file: File) => Promise<File>,
  charge: (reference: string) => Promise<unknown>,
): Promise<File> {
  const prepared = await prepare(file);
  await charge(reference);
  return prepared;
}