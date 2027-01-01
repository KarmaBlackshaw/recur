import type { TCacheFileSystem } from "@/utils/cache/types";

export async function replaceCachedFile(
  fs: TCacheFileSystem,
  isReplaced: (name: string) => boolean,
  fileName: string,
  contents: string
): Promise<string> {
  const names = await fs.list(fs.directory);
  for (const name of names.filter(isReplaced)) {
    await fs.remove(`${fs.directory}${name}`);
  }
  const uri = `${fs.directory}${fileName}`;
  await fs.write(uri, contents);
  return uri;
}
