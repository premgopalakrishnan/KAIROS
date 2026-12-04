import Preview from "./Preview";
export default function Page() {
  if (process.env.NODE_ENV === "production") return null;
  return <Preview />;
}
