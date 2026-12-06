// hashu.me: bundled images import as their URL.
declare module "*.png" {
  const src: string;
  export default src;
}
