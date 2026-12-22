import React, { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileText,
  Plus,
  Search,
  ShieldCheck,
  Upload,
  UserPlus,
} from 'lucide-react';
import {
  ADMIN_ALLOWED_TRANSITIONS,
  isAllowedHttpUrl,
  type BankApplication,
  type BankApplicationInput,
  type BankApplicationStatus,
  type BankAuditEvent,
  type BankDocumentMeta,
  type BankMemberRole,
  type BankMembership,
  type DirectoryBank,
  type DirectoryBranch,
  type DocumentType,
  type DocumentVerificationStatus,
} from '../types/domain.ts';
import {
  addApplicationDocumentMeta,
  addAuthorizedBranch,
  adminReviewBankApplication,
  createBankApplication,
  fetchAllMembershipsForAdmin,
  fetchApplicationDocuments,
  fetchBankAuditEvents,
  fetchBankBranches,
  seedDemoDirectoryBanks,
  updateApplicantBankApplication,
  upsertBankMembership,
  verifyApplicationDocument,
} from '../lib/firestoreRepo.ts';
import { BankApplicationForm } from './BankApplicationForm.tsx';
import { StatusText } from './StatusText.tsx';

interface BanksDirectoryViewProps {
  userUid: string | null;
  userEmail: string | null;
  isPlatformAdmin: boolean;
  directoryBanks: DirectoryBank[];
  myApplications: BankApplication[];
  allApplications: BankApplication[];
  onRefresh: () => Promise<void>;
  onRequireAuth: () => void;
}

type SubTab = 'directory' | 'apply' | 'applications' | 'admin';

async function computeFileSha256Hex(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const hashBuf = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export const BanksDirectoryView: React.FC<BanksDirectoryViewProps> = ({
  userUid,
  userEmail,
  isPlatformAdmin,
  directoryBanks,
  myApplications,
  allApplications,
  onRefresh,
  onRequireAuth,
}) => {
  const [subTab, setSubTab] = useState<SubTab>('directory');
  const [search, setSearch] = useState('');
  const [expandedBankId, setExpandedBankId] = useState<string | null>(null);
  const [branchesByBank, setBranchesByBank] = useState<Record<string, DirectoryBranch[]>>({});
  const [editingApp, setEditingApp] = useState<BankApplication | null>(null);

  // Detail inspector for My Applications & Admin Review
  const [selectedAppId, setSelectedAppId] = useState<string | null>(null);
  const [docs, setDocs] = useState<BankDocumentMeta[]>([]);
  const [auditEvents, setAuditEvents] = useState<BankAuditEvent[]>([]);
  const [reviewNotes, setReviewNotes] = useState('');
  const [docType, setDocType] = useState<DocumentType>('Banking License');
  const [docName, setDocName] = useState('');
  const [docChecksum, setDocChecksum] = useState('');
  const [docMime, setDocMime] = useState<'application/pdf' | 'image/png' | 'image/jpeg'>('application/pdf');
  const [docSize, setDocSize] = useState(124000);

  // Admin memberships & branch creation
  const [memberships, setMemberships] = useState<BankMembership[]>([]);
  const [memberBankId, setMemberBankId] = useState('');
  const [memberUid, setMemberUid] = useState('');
  const [memberEmail, setMemberEmail] = useState('');
  const [memberRole, setMemberRole] = useState<BankMemberRole>('branch_operator');
  const [newBranchName, setNewBranchName] = useState('');
  const [newBranchCode, setNewBranchCode] = useState('');
  const [newBranchCity, setNewBranchCity] = useState('');
  const [newBranchRouting, setNewBranchRouting] = useState('');
  const [newBranchAddress, setNewBranchAddress] = useState('');

  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const visibleApps = subTab === 'admin' && isPlatformAdmin ? allApplications : myApplications;
  const selectedApp = visibleApps.find((a) => a.applicationId === selectedAppId) || null;

  useEffect(() => {
    if (subTab === 'admin' && isPlatformAdmin) {
      fetchAllMembershipsForAdmin()
        .then(setMemberships)
        .catch(() => setMemberships([]));
    }
  }, [subTab, isPlatformAdmin]);

  useEffect(() => {
    if (!selectedAppId) {
      setDocs([]);
      setAuditEvents([]);
      return;
    }
    Promise.all([
      fetchApplicationDocuments(selectedAppId),
      fetchBankAuditEvents(selectedAppId),
    ])
      .then(([d, a]) => {
        setDocs(d);
        setAuditEvents(a);
      })
      .catch((err) => {
        setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to load application details.' });
      });
  }, [selectedAppId]);

  const toggleExpandBank = async (bankId: string) => {
    if (expandedBankId === bankId) {
      setExpandedBankId(null);
      return;
    }
    setExpandedBankId(bankId);
    if (!branchesByBank[bankId]) {
      try {
        const list = await fetchBankBranches(bankId);
        setBranchesByBank((prev) => ({ ...prev, [bankId]: list }));
      } catch (err) {
        setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to load authorized branches.' });
      }
    }
  };

  const handleSeedDirectory = async () => {
    setFeedback(null);
    setBusy(true);
    try {
      const count = await seedDemoDirectoryBanks();
      await onRefresh();
      setFeedback({ type: 'ok', text: `Loaded ${count} reference approved banks into the directory (live banking integration remains DISABLED).` });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to seed directory.' });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveApplication = async (input: BankApplicationInput, status: 'Draft' | 'Submitted') => {
    if (!userUid || !userEmail) {
      onRequireAuth();
      return;
    }
    if (editingApp) {
      await updateApplicantBankApplication(editingApp.applicationId, input, status, editingApp.status);
      setEditingApp(null);
      setSubTab('applications');
      setSelectedAppId(editingApp.applicationId);
    } else {
      const created = await createBankApplication(input, status);
      setSubTab('applications');
      setSelectedAppId(created.applicationId);
    }
    await onRefresh();
  };

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setDocName(file.name);
    setDocSize(file.size);
    if (file.type === 'application/pdf' || file.type === 'image/png' || file.type === 'image/jpeg') {
      setDocMime(file.type);
    }
    const hex = await computeFileSha256Hex(file);
    setDocChecksum(hex);
  };

  const handleAddDocumentMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAppId) return;
    setFeedback(null);
    setBusy(true);
    try {
      const res = await fetch('/api/v1/banks/documents/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          documentType: docType,
          fileName: docName,
          mimeType: docMime,
          sizeBytes: Number(docSize),
          sha256Checksum: docChecksum.trim().toLowerCase(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.valid) {
        setFeedback({ type: 'err', text: data.error || 'Document metadata validation failed.' });
        return;
      }
      await addApplicationDocumentMeta(selectedAppId, data.sanitized);
      setDocs(await fetchApplicationDocuments(selectedAppId));
      setAuditEvents(await fetchBankAuditEvents(selectedAppId));
      setDocName('');
      setDocChecksum('');
      setFeedback({ type: 'ok', text: 'Secure document metadata attached (no raw file binary stored).' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to attach document metadata.' });
    } finally {
      setBusy(false);
    }
  };

  const handleAdminDecision = async (targetStatus: BankApplicationStatus) => {
    if (!selectedApp) return;
    setFeedback(null);
    setBusy(true);
    try {
      const checkRes = await fetch('/api/v1/banks/applications/transition', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentStatus: selectedApp.status,
          targetStatus,
          actorRole: 'platform_admin',
          reviewNotes,
        }),
      });
      const checkData = await checkRes.json();
      if (!checkRes.ok || !checkData.allowed) {
        setFeedback({ type: 'err', text: checkData.error || 'Transition denied.' });
        return;
      }
      await adminReviewBankApplication(selectedApp, targetStatus, reviewNotes);
      setReviewNotes('');
      await onRefresh();
      setAuditEvents(await fetchBankAuditEvents(selectedApp.applicationId));
      setFeedback({
        type: 'ok',
        text: `Application moved to ${targetStatus}. Decision timestamp and administrator recorded.`,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Review decision failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleDocVerify = async (docId: string, status: DocumentVerificationStatus) => {
    if (!selectedApp) return;
    setBusy(true);
    try {
      await verifyApplicationDocument(selectedApp.applicationId, docId, status, `Reviewed by ${userEmail}`);
      setDocs(await fetchApplicationDocuments(selectedApp.applicationId));
      setAuditEvents(await fetchBankAuditEvents(selectedApp.applicationId));
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Document update failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleAssignMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memberBankId || !memberUid.trim() || !memberEmail.trim()) return;
    setBusy(true);
    try {
      await upsertBankMembership(memberBankId, memberUid, memberEmail, memberRole, 'Active');
      setMemberships(await fetchAllMembershipsForAdmin());
      setMemberUid('');
      setMemberEmail('');
      setFeedback({ type: 'ok', text: 'Tenant-scoped bank membership assigned.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to assign member.' });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleMembership = async (m: BankMembership) => {
    setBusy(true);
    try {
      await upsertBankMembership(
        m.bankId,
        m.userUid,
        m.userEmail,
        m.role,
        m.status === 'Active' ? 'Revoked' : 'Active'
      );
      setMemberships(await fetchAllMembershipsForAdmin());
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to update membership.' });
    } finally {
      setBusy(false);
    }
  };

  const handleAddBranch = async (bankId: string) => {
    if (!newBranchName.trim() || !newBranchCode.trim() || !newBranchCity.trim() || !newBranchRouting.trim()) return;
    setBusy(true);
    try {
      await addAuthorizedBranch(bankId, {
        branchCode: newBranchCode,
        branchName: newBranchName,
        city: newBranchCity,
        address: newBranchAddress || `${newBranchCity} Financial District`,
        routingCode: newBranchRouting,
        branchType: 'Cross-Branch Node',
      });
      const updated = await fetchBankBranches(bankId);
      setBranchesByBank((prev) => ({ ...prev, [bankId]: updated }));
      setNewBranchName('');
      setNewBranchCode('');
      setNewBranchCity('');
      setNewBranchRouting('');
      setNewBranchAddress('');
      setFeedback({ type: 'ok', text: 'Authorized branch added to approved directory listing.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to add branch.' });
    } finally {
      setBusy(false);
    }
  };

  const filteredBanks = directoryBanks.filter((b) => {
    const q = search.trim().toLowerCase();
    return (
      !q ||
      b.tradeName.toLowerCase().includes(q) ||
      b.legalName.toLowerCase().includes(q) ||
      b.swiftBic.toLowerCase().includes(q) ||
      b.headquartersCity.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Banks Directory &amp; Onboarding
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Approved institutions and authorized branches
            <span className="mx-2 text-slate-300" aria-hidden="true">·</span>
            Real banking integrations remain disabled until formally authorized
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md overflow-x-auto">
          <button
            type="button"
            onClick={() => setSubTab('directory')}
            className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
              subTab === 'directory' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Directory ({directoryBanks.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingApp(null);
              setSubTab('apply');
            }}
            className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
              subTab === 'apply' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Apply for Listing
          </button>
          <button
            type="button"
            onClick={() => setSubTab('applications')}
            className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
              subTab === 'applications' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            My Applications ({myApplications.length})
          </button>
          {isPlatformAdmin && (
            <button
              type="button"
              onClick={() => setSubTab('admin')}
              className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                subTab === 'admin' ? 'bg-white text-[#0F4C81] shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Admin Review ({allApplications.length})
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'err' ? 'alert' : 'status'}
          className={`rounded-md px-4 py-3 text-sm border ${
            feedback.type === 'err'
              ? 'bg-red-50 border-red-200 text-red-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* TAB 1: Approved Bank Directory */}
      {subTab === 'directory' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search approved bank, city, or SWIFT/BIC..."
                aria-label="Search approved banks"
                className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:border-[#0F4C81]"
              />
            </div>
            {isPlatformAdmin && directoryBanks.length === 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={handleSeedDirectory}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-[#0F4C81] bg-[#EFF6FF] rounded-md hover:bg-blue-100 transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Load Reference Banks
              </button>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
            {filteredBanks.length === 0 ? (
              <div className="p-10 text-center">
                <p className="text-sm font-medium text-slate-700">No approved banks in directory yet</p>
                <p className="text-xs text-slate-500 mt-1">
                  Submit a bank onboarding application to begin the controlled platform review process.
                </p>
                <button
                  type="button"
                  onClick={() => setSubTab('apply')}
                  className="mt-4 px-4 py-2 text-sm font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3A63] transition-colors"
                >
                  Apply for Bank Listing
                </button>
              </div>
            ) : (
              filteredBanks.map((bank) => {
                const isOpen = expandedBankId === bank.bankId;
                const branches = branchesByBank[bank.bankId] || [];
                return (
                  <div key={bank.bankId}>
                    <div className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
                      <button
                        type="button"
                        onClick={() => toggleExpandBank(bank.bankId)}
                        className="flex items-start gap-3 text-left flex-1 min-w-0"
                      >
                        {isOpen ? (
                          <ChevronDown className="w-4 h-4 mt-1 text-slate-500 shrink-0" aria-hidden="true" />
                        ) : (
                          <ChevronRight className="w-4 h-4 mt-1 text-slate-500 shrink-0" aria-hidden="true" />
                        )}
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                            <span className="text-base font-semibold text-slate-900">{bank.tradeName}</span>
                            <span className="font-mono text-xs text-slate-500">{bank.swiftBic}</span>
                          </div>
                          <p className="text-xs text-slate-600 mt-0.5 truncate">
                            {bank.legalName}
                            <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
                            {bank.regulatorName} ({bank.registrationNumber})
                            <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
                            {bank.headquartersCity}, {bank.country}
                          </p>
                        </div>
                      </button>
                      <div className="flex flex-wrap items-center gap-4 text-xs shrink-0 pl-7 md:pl-0">
                        <div>
                          <span className="text-slate-400 mr-1.5">Directory:</span>
                          <StatusText status={bank.listingStatus} />
                        </div>
                        <div>
                          <span className="text-slate-400 mr-1.5">Live API:</span>
                          <StatusText status={bank.liveIntegrationStatus} />
                        </div>
                        {isAllowedHttpUrl(bank.officialWebsite) && (
                          <a
                            href={bank.officialWebsite}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[#0F4C81] hover:underline whitespace-nowrap"
                          >
                            Website
                            <ExternalLink className="w-3 h-3" aria-hidden="true" />
                          </a>
                        )}
                      </div>
                    </div>

                    {isOpen && (
                      <div className="bg-slate-50 border-t border-slate-200 px-5 py-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                          <span className="font-medium text-slate-800">Authorized Branches</span>
                          <span>
                            Approved {new Date(bank.approvedAt).toLocaleDateString()} by {bank.approvedByEmail}
                          </span>
                        </div>
                        {branches.length === 0 ? (
                          <p className="text-xs text-slate-500">No active branches loaded yet.</p>
                        ) : (
                          <div className="overflow-x-auto bg-white border border-slate-200 rounded-md">
                            <table className="w-full text-xs">
                              <thead>
                                <tr className="bg-slate-50 text-left text-slate-500 border-b border-slate-200">
                                  <th className="py-2 px-3">Code</th>
                                  <th className="py-2 px-3">Branch Name</th>
                                  <th className="py-2 px-3">City</th>
                                  <th className="py-2 px-3">Routing / IFSC</th>
                                  <th className="py-2 px-3">Type</th>
                                  <th className="py-2 px-3">Status</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {branches.map((br) => (
                                  <tr key={br.branchId}>
                                    <td className="py-2 px-3 font-mono text-slate-800">{br.branchCode}</td>
                                    <td className="py-2 px-3 text-slate-900 font-medium">{br.branchName}</td>
                                    <td className="py-2 px-3 text-slate-600">{br.city}</td>
                                    <td className="py-2 px-3 font-mono text-slate-600">{br.routingCode}</td>
                                    <td className="py-2 px-3 text-slate-600">{br.branchType}</td>
                                    <td className="py-2 px-3"><StatusText status={br.status} /></td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                        {isPlatformAdmin && (
                          <div className="pt-2 grid grid-cols-1 sm:grid-cols-6 gap-2">
                            <input
                              placeholder="Branch Code"
                              value={newBranchCode}
                              onChange={(e) => setNewBranchCode(e.target.value)}
                              className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded"
                            />
                            <input
                              placeholder="Branch Name"
                              value={newBranchName}
                              onChange={(e) => setNewBranchName(e.target.value)}
                              className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded"
                            />
                            <input
                              placeholder="City"
                              value={newBranchCity}
                              onChange={(e) => setNewBranchCity(e.target.value)}
                              className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded"
                            />
                            <input
                              placeholder="Routing Code"
                              value={newBranchRouting}
                              onChange={(e) => setNewBranchRouting(e.target.value)}
                              className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded"
                            />
                            <input
                              placeholder="Address"
                              value={newBranchAddress}
                              onChange={(e) => setNewBranchAddress(e.target.value)}
                              className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded"
                            />
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleAddBranch(bank.bankId)}
                              className="px-3 py-1.5 text-xs font-medium text-white bg-[#0F4C81] rounded hover:bg-[#0B3A63]"
                            >
                              Add Branch
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* TAB 2: Application Form */}
      {subTab === 'apply' && (
        <BankApplicationForm
          initialValue={editingApp}
          onSave={handleSaveApplication}
          onCancel={editingApp ? () => { setEditingApp(null); setSubTab('applications'); } : undefined}
        />
      )}

      {/* TAB 3 & 4: Tenant-Isolated My Applications / Admin Review Queue */}
      {(subTab === 'applications' || (subTab === 'admin' && isPlatformAdmin)) && (
        <div className="space-y-6">
          {!userUid ? (
            <div className="bg-white border border-slate-200 rounded-lg p-10 text-center">
              <p className="text-sm font-medium text-slate-800">Sign in required for restricted applications</p>
              <p className="text-xs text-slate-500 mt-1">
                Bank onboarding records are strictly isolated per authenticated tenant and platform administrators.
              </p>
              <button
                type="button"
                onClick={onRequireAuth}
                className="mt-4 px-4 py-2 text-sm font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3A63]"
              >
                Sign In with Google
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Applications List */}
              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-slate-900">
                    {subTab === 'admin' ? 'All Onboarding Applications' : 'Your Tenant Applications'}
                  </h2>
                  <span className="text-xs font-mono text-slate-500 tabular-nums">{visibleApps.length}</span>
                </div>
                {visibleApps.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    No applications available in this scope.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 max-h-[560px] overflow-y-auto">
                    {visibleApps.map((a) => (
                      <button
                        key={a.applicationId}
                        type="button"
                        onClick={() => setSelectedAppId(a.applicationId)}
                        className={`w-full text-left px-4 py-3.5 transition-colors ${
                          selectedAppId === a.applicationId ? 'bg-[#EFF6FF]' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-sm font-medium text-slate-900 truncate">{a.tradeName}</span>
                          <StatusText status={a.status} />
                        </div>
                        <p className="text-xs text-slate-500 mt-1 truncate">
                          <span className="font-mono">{a.swiftBic}</span>
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          {a.applicantEmail}
                        </p>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Detail Inspector */}
              <div className="lg:col-span-2 space-y-6">
                {!selectedApp ? (
                  <div className="bg-white border border-slate-200 rounded-lg p-10 text-center text-sm text-slate-500">
                    Select an application to inspect legal details, document metadata, review actions, and audit history.
                  </div>
                ) : (
                  <>
                    <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
                      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3">
                        <div>
                          <h3 className="text-lg font-semibold text-slate-900">{selectedApp.legalName}</h3>
                          <p className="text-xs text-slate-500 mt-0.5">
                            <span className="font-mono">{selectedApp.applicationId}</span>
                            <span className="mx-1.5" aria-hidden="true">·</span>
                            {selectedApp.registrationNumber}
                            <span className="mx-1.5" aria-hidden="true">·</span>
                            Live integration: <span className="font-mono">{selectedApp.liveIntegrationStatus}</span>
                          </p>
                        </div>
                        <div className="flex items-center gap-3">
                          <StatusText status={selectedApp.status} />
                          {selectedApp.applicantUid === userUid &&
                            (selectedApp.status === 'Draft' ||
                              selectedApp.status === 'Additional Information Required') && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingApp(selectedApp);
                                  setSubTab('apply');
                                }}
                                className="px-3 py-1.5 text-xs font-medium text-[#0F4C81] bg-[#EFF6FF] rounded hover:bg-blue-100"
                              >
                                Edit &amp; Resubmit
                              </button>
                            )}
                        </div>
                      </div>

                      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5 text-xs">
                        <div>
                          <dt className="text-slate-500">Regulator &amp; Jurisdiction</dt>
                          <dd className="text-slate-900 font-medium">{selectedApp.regulatorName} · {selectedApp.regulatoryJurisdiction}</dd>
                        </div>
                        <div>
                          <dt className="text-slate-500">Authorized Representative</dt>
                          <dd className="text-slate-900 font-medium">{selectedApp.authorizedRepName} ({selectedApp.authorizedRepTitle})</dd>
                        </div>
                        <div>
                          <dt className="text-slate-500">Initial Branch</dt>
                          <dd className="text-slate-900 font-medium">{selectedApp.initialBranchName} ({selectedApp.initialBranchCode})</dd>
                        </div>
                        <div>
                          <dt className="text-slate-500">Technical Contact</dt>
                          <dd className="text-slate-900 font-medium">{selectedApp.techContactName} · {selectedApp.techContactEmail}</dd>
                        </div>
                        {selectedApp.lastReviewedByEmail && (
                          <div className="sm:col-span-2 pt-2 border-t border-slate-100">
                            <dt className="text-slate-500">Last Admin Decision</dt>
                            <dd className="text-slate-900 font-medium">
                              {selectedApp.lastReviewedByEmail} ·{' '}
                              {selectedApp.decisionTimestamp ? new Date(selectedApp.decisionTimestamp).toLocaleString() : '—'}
                              {selectedApp.reviewNotes ? ` — "${selectedApp.reviewNotes}"` : ''}
                            </dd>
                          </div>
                        )}
                      </dl>

                      {/* Platform Administrator Controlled Review Controls */}
                      {isPlatformAdmin && subTab === 'admin' && (
                        <div className="pt-4 border-t border-slate-200 space-y-3">
                          <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                            <ShieldCheck className="w-4 h-4 text-[#0F4C81]" aria-hidden="true" />
                            <span>Controlled Platform Administrator Review</span>
                          </div>
                          <textarea
                            rows={2}
                            value={reviewNotes}
                            onChange={(e) => setReviewNotes(e.target.value)}
                            placeholder="Review rationale (required for Rejected, Additional Information Required, or Suspended)..."
                            className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
                          />
                          <div className="flex flex-wrap gap-2">
                            {(ADMIN_ALLOWED_TRANSITIONS[selectedApp.status] || []).length === 0 ? (
                              <span className="text-xs text-slate-500">
                                No admin transitions available from {selectedApp.status} (applicant must submit Draft first).
                              </span>
                            ) : (
                              ADMIN_ALLOWED_TRANSITIONS[selectedApp.status].map((next) => (
                                <button
                                  key={next}
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleAdminDecision(next)}
                                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                                    next === 'Approved'
                                      ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                                      : next === 'Rejected' || next === 'Suspended'
                                      ? 'bg-red-700 text-white hover:bg-red-800'
                                      : 'bg-[#0F4C81] text-white hover:bg-[#0B3A63]'
                                  }`}
                                >
                                  Mark as {next}
                                </button>
                              ))
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Secure Document Metadata Section */}
                    <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
                      <div className="flex items-center gap-2">
                        <FileText className="w-4 h-4 text-slate-700" aria-hidden="true" />
                        <h4 className="text-sm font-semibold text-slate-900">Document Metadata &amp; Verification</h4>
                      </div>
                      {docs.length === 0 ? (
                        <p className="text-xs text-slate-500">No document metadata attached yet.</p>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-xs">
                            <thead>
                              <tr className="text-left text-slate-500 border-b border-slate-200">
                                <th className="py-2 pr-3">Type</th>
                                <th className="py-2 px-3">File Name</th>
                                <th className="py-2 px-3">SHA-256</th>
                                <th className="py-2 px-3">Status</th>
                                {isPlatformAdmin && subTab === 'admin' && <th className="py-2 pl-3">Verify</th>}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {docs.map((d) => (
                                <tr key={d.docId}>
                                  <td className="py-2 pr-3 font-medium text-slate-800">{d.documentType}</td>
                                  <td className="py-2 px-3 text-slate-600">{d.fileName}</td>
                                  <td className="py-2 px-3 font-mono text-slate-500">{d.sha256Checksum.slice(0, 12)}...</td>
                                  <td className="py-2 px-3"><StatusText status={d.verificationStatus} /></td>
                                  {isPlatformAdmin && subTab === 'admin' && (
                                    <td className="py-2 pl-3 whitespace-nowrap space-x-2">
                                      <button
                                        type="button"
                                        onClick={() => handleDocVerify(d.docId, 'Verified')}
                                        className="text-emerald-700 hover:underline font-medium"
                                      >
                                        Verify
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleDocVerify(d.docId, 'Rejected')}
                                        className="text-red-700 hover:underline font-medium"
                                      >
                                        Reject
                                      </button>
                                    </td>
                                  )}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}

                      <form onSubmit={handleAddDocumentMeta} className="pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <select
                          value={docType}
                          onChange={(e) => setDocType(e.target.value as DocumentType)}
                          className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded"
                        >
                          <option value="Banking License">Banking License</option>
                          <option value="Certificate of Incorporation">Certificate of Incorporation</option>
                          <option value="Board Resolution">Board Resolution</option>
                          <option value="Authorized Rep Mandate">Authorized Rep Mandate</option>
                          <option value="Regulatory Good Standing">Regulatory Good Standing</option>
                          <option value="Technical Architecture Attestation">Technical Architecture Attestation</option>
                        </select>
                        <label className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-300 rounded cursor-pointer hover:bg-slate-100">
                          <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                          Compute SHA-256 from Local File
                          <input type="file" accept=".pdf,.png,.jpg,.jpeg" className="sr-only" onChange={handleFilePick} />
                        </label>
                        <input
                          required
                          placeholder="File name (e.g. banking-license.pdf)"
                          value={docName}
                          onChange={(e) => setDocName(e.target.value)}
                          className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded"
                        />
                        <input
                          required
                          placeholder="64-char hex SHA-256 checksum"
                          value={docChecksum}
                          onChange={(e) => setDocChecksum(e.target.value)}
                          className="px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded"
                        />
                        <div className="sm:col-span-2 flex justify-end">
                          <button
                            type="submit"
                            disabled={busy}
                            className="px-3.5 py-1.5 text-xs font-medium text-white bg-[#0F4C81] rounded hover:bg-[#0B3A63]"
                          >
                            Attach Metadata Only
                          </button>
                        </div>
                      </form>
                    </div>

                    {/* Bank-Specific Audit Events & Review History */}
                    <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
                      <h4 className="text-sm font-semibold text-slate-900">Bank Audit Trail &amp; Review History</h4>
                      {auditEvents.length === 0 ? (
                        <p className="text-xs text-slate-500">No bank-specific events recorded yet.</p>
                      ) : (
                        <ul className="divide-y divide-slate-100 text-xs">
                          {auditEvents.map((ev) => (
                            <li key={ev.eventId} className="py-2.5 flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                              <div>
                                <p className="font-mono font-medium text-slate-800">{ev.eventType}</p>
                                <p className="text-slate-600 mt-0.5">{ev.summary}</p>
                                <p className="text-slate-400 mt-0.5">Actor: {ev.actorEmail}</p>
                              </div>
                              <span className="font-mono text-slate-500 whitespace-nowrap tabular-nums">
                                {new Date(ev.createdAt).toLocaleString()}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {/* Admin-only Bank Memberships & Roles Panel */}
          {isPlatformAdmin && subTab === 'admin' && (
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <div className="flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-[#0F4C81]" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-slate-900">Tenant-Scoped Bank Memberships &amp; Roles</h3>
              </div>
              <form onSubmit={handleAssignMember} className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
                <input
                  required
                  placeholder="Bank / App ID"
                  value={memberBankId}
                  onChange={(e) => setMemberBankId(e.target.value)}
                  className="px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-md"
                />
                <input
                  required
                  placeholder="User Firebase UID"
                  value={memberUid}
                  onChange={(e) => setMemberUid(e.target.value)}
                  className="px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-md"
                />
                <input
                  required
                  type="email"
                  placeholder="User Email"
                  value={memberEmail}
                  onChange={(e) => setMemberEmail(e.target.value)}
                  className="px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-md"
                />
                <select
                  value={memberRole}
                  onChange={(e) => setMemberRole(e.target.value as BankMemberRole)}
                  className="px-2.5 py-2 text-xs bg-white border border-slate-300 rounded-md"
                >
                  <option value="bank_admin">bank_admin</option>
                  <option value="branch_operator">branch_operator</option>
                  <option value="compliance_auditor">compliance_auditor</option>
                  <option value="integration_lead">integration_lead</option>
                </select>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-3 py-2 text-xs font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3A63]"
                >
                  Assign Role
                </button>
              </form>
              {memberships.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-left text-slate-500 border-b border-slate-200">
                        <th className="py-2 pr-3">Tenant / Bank ID</th>
                        <th className="py-2 px-3">User Email</th>
                        <th className="py-2 px-3">Role</th>
                        <th className="py-2 px-3">Status</th>
                        <th className="py-2 pl-3">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {memberships.map((m) => (
                        <tr key={m.membershipId}>
                          <td className="py-2 pr-3 font-mono text-slate-800">{m.bankId}</td>
                          <td className="py-2 px-3 text-slate-700">{m.userEmail}</td>
                          <td className="py-2 px-3 font-mono text-slate-700">{m.role}</td>
                          <td className="py-2 px-3"><StatusText status={m.status} /></td>
                          <td className="py-2 pl-3">
                            <button
                              type="button"
                              onClick={() => handleToggleMembership(m)}
                              className="text-[#0F4C81] hover:underline font-medium"
                            >
                              {m.status === 'Active' ? 'Revoke' : 'Reactivate'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
