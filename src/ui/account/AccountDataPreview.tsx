import { AccountDeletionPreview } from "./AccountDeletionPreview";
import { AccountExportPreview } from "./AccountExportPreview";

export function AccountDataPreview({
  signedIn,
  onDeletionScheduled,
}: {
  signedIn: boolean;
  onDeletionScheduled: () => void;
}) {
  return (
    <div className="grid gap-3 scroll-mt-8" id="account-data">
      {signedIn && (
        <h2 className="font-heading text-2xl" id="account-data-title">
          Account data
        </h2>
      )}
      {signedIn && <AccountExportPreview />}
      <AccountDeletionPreview onScheduled={onDeletionScheduled} />
    </div>
  );
}
