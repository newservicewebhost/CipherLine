import { useState, type FormEvent } from 'react';
import { Check, Flag, X } from 'lucide-react';
import { submitAbuseReport } from '../lib/adminService';
import type { ReportReason, ReportTargetType } from '../lib/types';

interface ReportModalProps {
  reporterUid: string;
  reporterName: string;
  targetType: ReportTargetType;
  targetId: string;
  targetTitle: string;
  onClose: () => void;
}

const REASON_OPTIONS: Array<{ value: ReportReason; label: string }> = [
  { value: 'spam', label: 'Spam or unwanted messages' },
  { value: 'harassment', label: 'Harassment or abusive behavior' },
  { value: 'scam', label: 'Scam, phishing, or impersonation' },
  { value: 'inappropriate', label: 'Inappropriate content' },
  { value: 'bug', label: 'App issue or technical bug' },
  { value: 'other', label: 'Other safety concern' },
];

export function ReportModal({
  reporterUid,
  reporterName,
  targetType,
  targetId,
  targetTitle,
  onClose,
}: ReportModalProps) {
  const [reason, setReason] = useState<ReportReason>(targetType === 'support' ? 'bug' : 'spam');
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await submitAbuseReport({
        reporterUid,
        reporterName,
        targetType,
        targetId,
        targetTitle,
        reason,
        details,
      });
      setSubmitted(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send report right now.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={() => !submitting && onClose()}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md cl-surface border cl-border rounded-2xl p-5 space-y-4 shadow-2xl"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Flag className="w-4 h-4 text-rose-500" />
            <h3 className="font-display text-sm font-bold cl-text">
              {targetType === 'support' ? 'Contact Admin Support' : `Report ${targetTitle}`}
            </h3>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Close report dialog"
            className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-xl cl-text-muted hover:cl-text"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {submitted ? (
          <div className="py-4 space-y-4 text-center">
            <div className="w-11 h-11 mx-auto rounded-full cl-accent-soft flex items-center justify-center">
              <Check className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold cl-text">Report sent to Admin Team</p>
              <p className="text-xs cl-text-muted leading-relaxed">
                Thank you. Our moderation team can now review this directly inside the Admin Panel.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-5 rounded-xl cl-accent-bg text-xs font-semibold"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium cl-text-muted">Reason</label>
              <select
                value={reason}
                onChange={(e) => setReason(e.target.value as ReportReason)}
                className="w-full min-h-[42px] cl-surface-2 border cl-border rounded-xl px-3 text-xs cl-text focus:outline-none focus:border-[var(--cl-accent)]"
              >
                {REASON_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium cl-text-muted">
                Details (optional)
              </label>
              <textarea
                rows={3}
                maxLength={600}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                placeholder="Share what happened so the admin team can act quickly..."
                className="w-full cl-surface-2 border cl-border rounded-xl p-3 text-xs cl-text placeholder:text-slate-500 focus:outline-none focus:border-[var(--cl-accent)] resize-none"
              />
            </div>

            {error && <p className="text-xs text-rose-500 dark:text-rose-400">{error}</p>}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={submitting}
                onClick={onClose}
                className="min-h-[40px] px-4 rounded-xl cl-surface-2 border cl-border text-xs font-medium cl-text"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[40px] px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold disabled:opacity-50"
              >
                {submitting ? 'Sending...' : 'Submit Report'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
