export default function SentWithPE({ from }: { from: string }) {
  return (
    <div className="mt-1 text-center font-heading uppercase tracking-[0.18em] text-[10px] text-gray-500">
      <a href={"https://production-engine.com/estimator?from=" + from} rel="noopener" target="_blank">
        Sent with Production Engine
      </a>
    </div>
  );
}
