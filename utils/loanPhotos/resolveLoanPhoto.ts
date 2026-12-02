import { LOAN_PHOTO_DIR } from "@/utils/loanPhotos/loanPhotoDir";

export function resolveLoanPhoto(name: string): string {
  return `${LOAN_PHOTO_DIR}${name}`;
}
