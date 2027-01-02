import React from 'react';
import { CheckCircle2, Download, Printer } from 'lucide-react';
import type { DigitalReceipt } from '../lib/cardlessClient.ts';
import { formatINR } from '../types/domain.ts';

interface ReceiptCardProps {
  receipt: DigitalReceipt;
}

export const ReceiptCard: React.FC<ReceiptCardProps> = ({ receipt }) => {
  const handleDownload = () => {
    const lines = [
      '==============================================',
      'SECURECROSS — DIGITAL WITHDRAWAL RECEIPT',
      'SIMULATED POC RECEIPT (NO LIVE FUNDS MOVED)',
      '==============================================',
      `Receipt Number   : ${receipt.receiptNumber}`,
      `Transaction Ref  : ${receipt.transactionRef}`,
      `Date & Time      : ${new Date(receipt.issuedAt).toLocaleString()}`,
      `Status           : ${receipt.finalStatus}`,
      '----------------------------------------------',
      `Bank             : ${receipt.bankName}`,
      `Collecting Branch: ${receipt.collectingBranchName} (${receipt.collectingBranchCode})`,
      `Account Holder   : ${receipt.customerDisplayName}`,
      `Account (Masked) : ${receipt.maskedAccountNumber} (${receipt.accountType})`,
      '----------------------------------------------',
      `Withdrawal Amount: ${formatINR(receipt.requestedAmount)}`,
      `Service Charge   : ${formatINR(receipt.serviceCharge)}`,
      `Applicable Tax   : ${formatINR(receipt.taxAmount)}`,
      `Total Debit      : ${formatINR(receipt.totalDebit)}`,
      '----------------------------------------------',
      `Ledger Debit Ref : ${receipt.ledgerDebitId}`,
      `Paid By          : ${receipt.cashPaidByTeller}`,
      '==============================================',
      receipt.disclaimer,
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${receipt.receiptNumber}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="bg-white border border-[#E2E8F0] rounded-2xl p-6 space-y-5 print:border-0 print:p-0">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E2E8F0] pb-4">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#16A34A] inline-flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
            Simulated POC Receipt
          </p>
          <h3 className="text-lg font-bold text-[#172554]">Cardless Cash Withdrawal Receipt</h3>
          <p className="text-xs font-mono text-[#64748B]">{receipt.receiptNumber}</p>
        </div>

        <div className="flex items-center gap-2 print:hidden">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-xl border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-xs font-medium text-[#172554] cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
            Print
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Download
          </button>
        </div>
      </div>

      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-3 text-xs">
        <div className="flex justify-between sm:block border-b border-[#F1F5F9] pb-2">
          <dt className="text-[#64748B]">Transaction Reference</dt>
          <dd className="font-mono font-semibold text-[#172554] mt-0.5">{receipt.transactionRef}</dd>
        </div>
        <div className="flex justify-between sm:block border-b border-[#F1F5F9] pb-2">
          <dt className="text-[#64748B]">Date &amp; Time</dt>
          <dd className="font-mono text-[#172554] mt-0.5">
            {new Date(receipt.issuedAt).toLocaleString()}
          </dd>
        </div>
        <div className="flex justify-between sm:block border-b border-[#F1F5F9] pb-2">
          <dt className="text-[#64748B]">Collecting Bank &amp; Branch</dt>
          <dd className="font-medium text-[#172554] mt-0.5">
            {receipt.bankName} · {receipt.collectingBranchName} ({receipt.collectingBranchCode})
          </dd>
        </div>
        <div className="flex justify-between sm:block border-b border-[#F1F5F9] pb-2">
          <dt className="text-[#64748B]">Account (Masked)</dt>
          <dd className="font-mono text-[#172554] mt-0.5">
            {receipt.maskedAccountNumber} · {receipt.accountType}
          </dd>
        </div>
        <div className="flex justify-between sm:block border-b border-[#F1F5F9] pb-2">
          <dt className="text-[#64748B]">Account Holder</dt>
          <dd className="font-medium text-[#172554] mt-0.5">{receipt.customerDisplayName}</dd>
        </div>
        <div className="flex justify-between sm:block border-b border-[#F1F5F9] pb-2">
          <dt className="text-[#64748B]">Ledger Debit Ref</dt>
          <dd className="font-mono text-[#172554] mt-0.5">{receipt.ledgerDebitId}</dd>
        </div>
      </dl>

      <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-4 space-y-2 text-xs">
        <div className="flex justify-between">
          <span className="text-[#64748B]">Withdrawal Amount</span>
          <span className="font-mono font-semibold text-[#172554] tabular-nums">
            {formatINR(receipt.requestedAmount)}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-[#64748B]">Service Charge</span>
          <span className="font-mono text-[#172554] tabular-nums">
            {formatINR(receipt.serviceCharge)}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-[#64748B]">Applicable Tax</span>
          <span className="font-mono text-[#172554] tabular-nums">
            {formatINR(receipt.taxAmount)}
          </span>
        </div>
        <div className="flex justify-between pt-2 border-t border-[#E2E8F0] text-sm">
          <span className="font-bold text-[#172554]">Total Debited</span>
          <span className="font-mono font-bold text-[#172554] tabular-nums">
            {formatINR(receipt.totalDebit)}
          </span>
        </div>
      </div>

      <p className="text-[11px] text-[#64748B] leading-relaxed">{receipt.disclaimer}</p>
    </div>
  );
};
