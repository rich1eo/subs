/** Files imported `with { type: "text" }` arrive as their text (TypeScript before 7.1 types imports by extension). */
declare module "*.md" {
  const text: string;
  export default text;
}
