import * as FileSystem from "expo-file-system/legacy";
import { newLoanPhotoPath } from "@/utils/loanPhotos/newLoanPhotoPath";

export async function saveLoanPhoto(pickedUri: string): Promise<string> {
  const { name, path } = await newLoanPhotoPath(pickedUri);
  await FileSystem.copyAsync({ from: pickedUri, to: path });
  return name;
}
