import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, ShieldCheck } from 'lucide-react';
import {
  BankApplicationInputSchema,
  type BankApplication,
  type BankApplicationInput,
} from '../types/domain.ts';

interface BankApplicationFormProps {
  initialValue?: BankApplication | null;
  onSave: (input: BankApplicationInput, targetStatus: 'Draft' | 'Submitted') => Promise<void>;
  onCancel?: () => void;
}

const EMPTY_FORM: BankApplicationInput = {
  legalName: '',
  tradeName: '',
  entityType: 'Scheduled Commercial Bank',
  country: 'India',
  incorporationDate: '2018-04-01',
  headquartersAddress: '',
  headquartersCity: '',
  regulatorName: 'Reserve Bank of India',
  registrationNumber: '',
  regulatoryJurisdiction: 'India',
  swiftBic: '',
  officialEmail: '',
  officialPhone: '',
  officialWebsite: 'https://',
  authorizedRepName: '',
  authorizedRepTitle: '',
  authorizedRepEmail: '',
  authorizedRepIdRef: '',
  initialBranchCode: '',
  initialBranchName: '',
  initialBranchCity: '',
  initialBranchAddress: '',
  initialBranchRoutingCode: '',
  initialBranchType: 'Headquarters',
  techContactName: '',
  techContactEmail: '',
  techContactPhone: '',
  techIntegrationTier: 'Directory Only',
};

export const BankApplicationForm: React.FC<BankApplicationFormProps> = ({
  initialValue,
  onSave,
  onCancel,
}) => {
  const [form, setForm] = useState<BankApplicationInput>(() =>
    initialValue
      ? {
          legalName: initialValue.legalName,
          tradeName: initialValue.tradeName,
          entityType: initialValue.entityType,
          country: initialValue.country,
          incorporationDate: initialValue.incorporationDate,
          headquartersAddress: initialValue.headquartersAddress,
          headquartersCity: initialValue.headquartersCity,
          regulatorName: initialValue.regulatorName,
          registrationNumber: initialValue.registrationNumber,
          regulatoryJurisdiction: initialValue.regulatoryJurisdiction,
          swiftBic: initialValue.swiftBic,
          officialEmail: initialValue.officialEmail,
          officialPhone: initialValue.officialPhone,
          officialWebsite: initialValue.officialWebsite,
          authorizedRepName: initialValue.authorizedRepName,
          authorizedRepTitle: initialValue.authorizedRepTitle,
          authorizedRepEmail: initialValue.authorizedRepEmail,
          authorizedRepIdRef: initialValue.authorizedRepIdRef,
          initialBranchCode: initialValue.initialBranchCode,
          initialBranchName: initialValue.initialBranchName,
          initialBranchCity: initialValue.initialBranchCity,
          initialBranchAddress: initialValue.initialBranchAddress,
          initialBranchRoutingCode: initialValue.initialBranchRoutingCode,
          initialBranchType: initialValue.initialBranchType,
          techContactName: initialValue.techContactName,
          techContactEmail: initialValue.techContactEmail,
          techContactPhone: initialValue.techContactPhone,
          techIntegrationTier: initialValue.techIntegrationTier,
        }
      : EMPTY_FORM
  );
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const update = <K extends keyof BankApplicationInput>(key: K, value: BankApplicationInput[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const handleSubmit = async (targetStatus: 'Draft' | 'Submitted') => {
    setFormError(null);
    setNotice(null);
    setFieldErrors({});

    // Frontend Zod validation
    const clientParsed = BankApplicationInputSchema.safeParse(form);
    if (!clientParsed.success) {
      setFieldErrors(clientParsed.error.flatten().fieldErrors as Record<string, string[]>);
      setFormError('Please correct the highlighted fields before saving.');
      return;
    }

    setSaving(true);
    try {
      // Authoritative backend validation (also blocks prohibited secrets/credentials/biometrics)
      const res = await fetch('/api/v1/banks/applications/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(clientParsed.data),
      });
      const data = await res.json();
      if (!res.ok || !data.valid) {
        if (data.fieldErrors) setFieldErrors(data.fieldErrors);
        setFormError(data.error || 'Server validation rejected this application.');
        return;
      }

      await onSave(data.sanitized as BankApplicationInput, targetStatus);
      setNotice(
        targetStatus === 'Submitted'
          ? 'Application submitted for controlled platform administrator review. Live banking integration remains DISABLED.'
          : 'Application saved as Draft.'
      );
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save bank application.');
    } finally {
      setSaving(false);
    }
  };

  const renderField = (
    name: keyof BankApplicationInput,
    label: string,
    opts?: { type?: string; placeholder?: string; required?: boolean }
  ) => {
    const err = fieldErrors[name]?.[0];
    return (
      <div>
        <label htmlFor={`ba-${name}`} className="block text-xs font-medium text-slate-700 mb-1">
          {label}
          {opts?.required !== false && <span className="text-red-600 ml-0.5">*</span>}
        </label>
        <input
          id={`ba-${name}`}
          type={opts?.type || 'text'}
          value={String(form[name])}
          onChange={(e) => update(name, e.target.value as BankApplicationInput[typeof name])}
          placeholder={opts?.placeholder}
          className={`w-full px-3 py-2 text-sm bg-white border rounded-md ${
            err ? 'border-red-400 focus:outline-red-600' : 'border-slate-300 focus:border-[#2563EB]'
          }`}
        />
        {err && <p className="text-xs text-red-700 mt-1">{err}</p>}
      </div>
    );
  };

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-6">
      <div className="flex items-start gap-3 bg-slate-50 border border-slate-200 rounded-md p-4 text-xs text-slate-700">
        <ShieldCheck className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" aria-hidden="true" />
        <div>
          <p className="font-semibold text-slate-900">Controlled Onboarding &amp; Data-Minimization Policy</p>
          <p className="mt-0.5">
            Applications are never approved automatically. Directory listing approval is strictly separate from live banking integration authorization, which remains <span className="font-mono font-medium">DISABLED</span>. Do not submit customer banking credentials, production API secrets, or biometric data.
          </p>
        </div>
      </div>

      {formError && (
        <div className="bg-red-50 border border-red-200 text-red-800 rounded-md px-4 py-3 text-sm flex items-start gap-2" role="alert">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
          <span>{formError}</span>
        </div>
      )}
      {notice && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-md px-4 py-3 text-sm flex items-start gap-2" role="status">
          <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
          <span>{notice}</span>
        </div>
      )}

      {/* Section 1: Legal Identity */}
      <fieldset className="space-y-4">
        <legend className="text-sm font-semibold text-slate-900 border-b border-slate-200 pb-2 w-full">
          01. Bank Legal Identity
        </legend>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 pt-1">
          {renderField('legalName', 'Legal Entity Name', { placeholder: 'e.g. Sahyadri Commercial Bank Ltd.' })}
          {renderField('tradeName', 'Operating / Trade Name', { placeholder: 'e.g. Sahyadri Bank' })}
          {renderField('entityType', 'Entity Type', { placeholder: 'e.g. Scheduled Commercial Bank' })}
          {renderField('country', 'Country of Incorporation')}
          {renderField('incorporationDate', 'Incorporation Date', { type: 'date' })}
          {renderField('headquartersCity', 'Headquarters City')}
          <div className="md:col-span-2 lg:col-span-3">
            {renderField('headquartersAddress', 'Registered Headquarters Address')}
          </div>
        </div>
      </fieldset>

      {/* Section 2: Regulatory Registration */}
      <fieldset className="space-y-4">
        <legend className="text-sm font-semibold text-slate-900 border-b border-slate-200 pb-2 w-full">
          02. Applicable Regulatory Registration
        </legend>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 pt-1">
          {renderField('regulatorName', 'Primary Regulator')}
          {renderField('registrationNumber', 'License / Registration Number', { placeholder: 'e.g. RBI-LIC-2026-0412' })}
          {renderField('regulatoryJurisdiction', 'Regulatory Jurisdiction')}
          {renderField('swiftBic', 'SWIFT / BIC Code (8–11 chars)', { placeholder: 'e.g. SAHYINBBXXX' })}
        </div>
      </fieldset>

      {/* Section 3: Official Contact & Authorized Representative */}
      <fieldset className="space-y-4">
        <legend className="text-sm font-semibold text-slate-900 border-b border-slate-200 pb-2 w-full">
          03. Official Contact &amp; Authorized Representative
        </legend>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 pt-1">
          {renderField('officialEmail', 'Official Bank Email', { type: 'email', placeholder: 'compliance@bank.example' })}
          {renderField('officialPhone', 'Official Telephone', { placeholder: '+91-22-55550100' })}
          {renderField('officialWebsite', 'Official Website (https://)', { type: 'url', placeholder: 'https://bank.example' })}
          {renderField('authorizedRepName', 'Authorized Representative Name')}
          {renderField('authorizedRepTitle', 'Title / Role', { placeholder: 'Chief Compliance Officer' })}
          {renderField('authorizedRepEmail', 'Representative Email', { type: 'email' })}
          {renderField('authorizedRepIdRef', 'Board Mandate / Ref Code', { placeholder: 'Non-sensitive ref only' })}
        </div>
      </fieldset>

      {/* Section 4: Initial Branch Registration & Technical Contact */}
      <fieldset className="space-y-4">
        <legend className="text-sm font-semibold text-slate-900 border-b border-slate-200 pb-2 w-full">
          04. Initial Branch &amp; Technical Integration Contact
        </legend>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 pt-1">
          {renderField('initialBranchCode', 'Initial Branch Code', { placeholder: 'e.g. MUM-MAIN-01' })}
          {renderField('initialBranchName', 'Initial Branch Name')}
          {renderField('initialBranchCity', 'Branch City')}
          {renderField('initialBranchRoutingCode', 'IFSC / Routing Code', { placeholder: 'e.g. SAHY0000101' })}
          <div>
            <label htmlFor="ba-initialBranchType" className="block text-xs font-medium text-slate-700 mb-1">
              Branch Type<span className="text-red-600 ml-0.5">*</span>
            </label>
            <select
              id="ba-initialBranchType"
              value={form.initialBranchType}
              onChange={(e) =>
                update('initialBranchType', e.target.value as BankApplicationInput['initialBranchType'])
              }
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
            >
              <option value="Headquarters">Headquarters</option>
              <option value="Full-Service">Full-Service</option>
              <option value="Regional Hub">Regional Hub</option>
              <option value="Cross-Branch Node">Cross-Branch Node</option>
            </select>
          </div>
          <div>
            <label htmlFor="ba-techIntegrationTier" className="block text-xs font-medium text-slate-700 mb-1">
              Planned Integration Tier<span className="text-red-600 ml-0.5">*</span>
            </label>
            <select
              id="ba-techIntegrationTier"
              value={form.techIntegrationTier}
              onChange={(e) =>
                update('techIntegrationTier', e.target.value as BankApplicationInput['techIntegrationTier'])
              }
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
            >
              <option value="Directory Only">Directory Only</option>
              <option value="Sandbox Planned">Sandbox Planned (Disabled)</option>
              <option value="mTLS Planned">mTLS Planned (Disabled)</option>
            </select>
          </div>
          <div className="md:col-span-2 lg:col-span-3">
            {renderField('initialBranchAddress', 'Initial Branch Street Address')}
          </div>
          {renderField('techContactName', 'Technical Contact Name')}
          {renderField('techContactEmail', 'Technical Contact Email', { type: 'email' })}
          {renderField('techContactPhone', 'Technical Contact Phone')}
        </div>
      </fieldset>

      <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-end gap-3">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors"
          >
            Cancel
          </button>
        )}
        <button
          type="button"
          disabled={saving}
          onClick={() => handleSubmit('Draft')}
          className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-60 transition-colors"
        >
          Save Draft
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={() => handleSubmit('Submitted')}
          className="px-5 py-2 text-sm font-medium text-white bg-[#2563EB] rounded-md hover:bg-[#1D4ED8] disabled:opacity-60 transition-colors"
        >
          {saving ? 'Submitting...' : 'Submit for Review'}
        </button>
      </div>
    </div>
  );
};
