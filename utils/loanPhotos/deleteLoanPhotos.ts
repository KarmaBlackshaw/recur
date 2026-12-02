import * as FileSystem from "expo-file-system/legacy";
import { resolveLoanPhoto } from "@/utils/loanPhotos/resolveLoanPhoto";

export async function deleteLoanPhotos(names: string[]): Promise<void> {
  await Promise.all(names.map((name) => FileSystem.deleteAsync(resolveLoanPhoto(name), { idempotent: true })));
}
