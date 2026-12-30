/** Shown when a feature needs a plugin that the server does not have. */
export function SetupNotice({
  title,
  message,
  code,
}: {
  title: string;
  message: string;
  code: string;
}) {
  return (
    <div className="mx-auto my-8 grid max-w-xl gap-4">
      <div>
        <h1 className="text-xl font-semibold">{title}</h1>
        <p className="text-muted-foreground mt-1.5">{message}</p>
      </div>
      <pre className="bg-muted overflow-x-auto rounded-md border p-4 font-mono text-[13px]">
        <code>{code}</code>
      </pre>
    </div>
  );
}
