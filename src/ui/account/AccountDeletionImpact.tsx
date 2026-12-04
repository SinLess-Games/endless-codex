export function AccountDeletionImpact() {
  return (
    <details className="rounded border p-3">
      <summary className="cursor-pointer">What happens to my data?</summary>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        <li>Your private profile, uploaded picture, account data and saved export are removed.</li>
        <li>Campaigns you own that were never shared are removed.</li>
        <li>Shared campaign history stays, but no longer identifies you.</li>
      </ul>
    </details>
  );
}
