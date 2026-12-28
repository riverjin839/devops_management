import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { useToast } from '@/components/common';

const COPY_FAILED = '복사할 수 없습니다(HTTPS 필요)';
export function CopyButton({ value, className = '' }: { value: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  const toast = useToast();
  const handleCopy = (e: React.MouseEvent) => {
    e.stopPropagation();
    // 비보안 컨텍스트(HTTP 폐쇄망)에서는 navigator.clipboard 자체가 없다 — 무음 TypeError 대신 알린다.
    const pending = navigator.clipboard?.writeText(value);
    if (!pending) {
      toast.error(COPY_FAILED);
      return;
    }
    pending.then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      },
      () => toast.error(COPY_FAILED),
    );
  };
  return (
    <button
      type="button"
      onClick={handleCopy}
      className={`inline-flex items-center justify-center p-1 rounded-xl hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors ${className}`}
      title="복사"
      aria-label={`${value} 복사`}
    >
      {copied ? <Check className="w-3 h-3 text-status-healthy" /> : <Copy className="w-3 h-3" />}
    </button>
  );
}
