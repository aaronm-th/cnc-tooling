declare module 'occt-import-js' {
  const occtimportjs: (overrides?: { locateFile?: (path: string) => string }) => Promise<any>;
  export default occtimportjs;
}
