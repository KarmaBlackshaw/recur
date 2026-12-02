import * as FileSystem from "expo-file-system/legacy";
import { LOAN_PHOTO_DIR } from "@/utils/loanPhotos/loanPhotoDir";
import { photoExtension } from "@/utils/loanPhotos/photoExtension";

export async function newLoanPhotoPath(sourceName: string): Promise<{ name: string; path: string }> {
  await FileSystem.makeDirectoryAsync(LOAN_PHOTO_DIR, { intermediates: true });
  const name = `${Date.now()}-${Math.random().toString(36).slice(2)}.${photoExtension(sourceName)}`;
  return { name, path: `${LOAN_PHOTO_DIR}${name}` };
}
