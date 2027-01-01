export interface TCacheFileSystem {
  directory: string;
  list: (directory: string) => Promise<string[]>;
  remove: (uri: string) => Promise<void>;
  write: (uri: string, contents: string) => Promise<void>;
}
