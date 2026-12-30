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
    <div className="flex justify-center py-8">
      <div className="bg-blue-50 border border-blue-200 rounded-2xl p-8 max-w-xl w-full">
        <h2 className="text-xl font-bold text-gray-900 mb-2">{title}</h2>
        <p className="text-gray-600 mb-6">{message}</p>
        <pre className="bg-white border border-blue-200 rounded-xl p-4 text-sm overflow-x-auto">
          <code>{code}</code>
        </pre>
      </div>
    </div>
  );
}
