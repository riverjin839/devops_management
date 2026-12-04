import { useEffect, useId, useState } from 'react';
import { X } from 'lucide-react';
import { Addon } from '@/types';
import { useCreateAddon, useUpdateAddon } from '@/hooks/useCluster';
import { useToast } from '@/components/common';
import { useModalA11y } from '@/components/common/useModalA11y';
import { formatApiError } from '@/lib/utils';
import { InfoHint } from '@/components/common/InfoHint';
import { ADDON_TYPE_ICON } from './addonIcons';

/** 템플릿 아이콘 — 기본 타입은 lucide, 커스텀 타입만 저장된 아이콘 문자 (§12.12-9). */
function AddonTemplateIcon({ type, icon }: { type: string; icon: string }) {
  const Icon = ADDON_TYPE_ICON[type];
  if (Icon) return <Icon className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />;
  return <span className="w-4 text-center shrink-0" aria-hidden="true">{icon}</span>;
}

interface AddAddonModalProps {
  isOpen: boolean;
  onClose: () => void;
  clusterId: string;
  editingAddon?: Addon | null;
}

const ADDON_TEMPLATES = [
  {
    label: 'K8s 코어',
    items: [
      { name: 'etcd 리더', type: 'etcd-leader', icon: '', description: '리더 선출과 헬스 상태를 점검한다', configFields: [] },
      { name: '노드 상태', type: 'node-check', icon: '', description: '노드 Ready 여부와 압박(Pressure) 조건을 점검한다', configFields: [] },
      { name: '컨트롤 플레인', type: 'control-plane', icon: '', description: 'API 서버·스케줄러·컨트롤러 매니저를 점검한다', configFields: [] },
      { name: 'CoreDNS', type: 'system-pod', icon: '', description: '클러스터 DNS 서비스를 점검한다', configFields: [] },
    ],
  },
  {
    label: 'DevOps 도구',
    items: [
      {
        name: 'Nexus 저장소', type: 'nexus', icon: '', description: '쓰기 가능 여부와 가용성을 점검한다',
        configFields: [{ key: 'url', label: 'Nexus URL', placeholder: 'http://nexus.devops.svc:8081', required: true }],
      },
      {
        name: 'Jenkins', type: 'jenkins', icon: '', description: '모드·실행기·대기열을 점검한다',
        configFields: [
          { key: 'url', label: 'Jenkins URL', placeholder: 'http://jenkins.devops.svc:8080', required: true },
          { key: 'username', label: 'Username', placeholder: '(optional)', required: false },
          { key: 'api_token', label: 'API Token', placeholder: '(optional)', required: false },
        ],
      },
      {
        name: 'ArgoCD', type: 'argocd', icon: '', description: '애플리케이션 동기화·헬스 상태를 점검한다',
        configFields: [{ key: 'namespace', label: 'Namespace', placeholder: 'argocd', required: false }],
      },
      {
        name: 'Keycloak', type: 'keycloak', icon: '', description: '인증 서비스 준비 상태와 DB 상태를 점검한다',
        configFields: [{ key: 'url', label: 'Keycloak URL', placeholder: 'http://keycloak.auth.svc:8080', required: true }],
      },
    ],
  },
];

type ConfigField = { key: string; label: string; placeholder: string; required: boolean };
type Template = { name: string; type: string; icon: string; description: string; configFields: ConfigField[] };

export function AddAddonModal({ isOpen, onClose, clusterId, editingAddon }: AddAddonModalProps) {
  const [selected, setSelected] = useState<Template | null>(null);
  const [configValues, setConfigValues] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const toast = useToast();
  const createAddon = useCreateAddon();
  const updateAddon = useUpdateAddon();
  const dialogRef = useModalA11y(isOpen, onClose);
  const titleId = useId();

  useEffect(() => {
    if (!isOpen) {
      setSelected(null);
      setConfigValues({});
      return;
    }

    if (editingAddon) {
      const template = ADDON_TEMPLATES.flatMap((group) => group.items).find((tpl) => tpl.type === editingAddon.type) ?? null;
      setSelected(template);
      const existingConfig: Record<string, string> = {};
      Object.entries(editingAddon.config ?? {}).forEach(([key, value]) => {
        existingConfig[key] = String(value);
      });
      setConfigValues(existingConfig);
    }
  }, [isOpen, editingAddon]);

  if (!isOpen) return null;

  const handleSelect = (tpl: Template) => {
    setSelected(tpl);
    // pre-fill defaults from placeholders
    const defaults: Record<string, string> = {};
    tpl.configFields.forEach((f) => {
      if (f.required && f.placeholder && !f.placeholder.startsWith('(')) {
        defaults[f.key] = f.placeholder;
      }
    });
    setConfigValues(defaults);
  };

  const currentTemplate = selected ?? ADDON_TEMPLATES.flatMap((group) => group.items).find((tpl) => tpl.type === editingAddon?.type) ?? null;

  const handleSubmit = async () => {
    if (editingAddon) {
      const config: Record<string, string> = {};
      Object.entries(configValues).forEach(([key, value]) => {
        const trimmed = value.trim();
        if (trimmed) config[key] = trimmed;
      });

      setSaving(true);
      try {
        await updateAddon.mutateAsync({
          id: editingAddon.id,
          data: {
            clusterId: editingAddon.clusterId,
            name: editingAddon.name,
            type: editingAddon.type,
            icon: editingAddon.icon,
            description: editingAddon.description,
            config: Object.keys(config).length > 0 ? config : undefined,
          },
        });
        setSelected(null);
        setConfigValues({});
        onClose();
      } catch (err) {
        toast.error('수정 실패', formatApiError(err, '저장 중 오류가 발생했습니다.'));
      } finally {
        setSaving(false);
      }
      return;
    }

    if (!selected || !clusterId) return;

    const config: Record<string, string> = {};
    let valid = true;
    selected.configFields.forEach((f) => {
      const val = configValues[f.key]?.trim() || '';
      if (f.required && !val) {
        valid = false;
      }
      if (val) config[f.key] = val;
    });

    if (!valid) return;

    setSaving(true);
    try {
      await createAddon.mutateAsync({
        clusterId,
        name: selected.name,
        type: selected.type,
        icon: selected.icon,
        description: selected.description,
        config: Object.keys(config).length > 0 ? config : undefined,
      });
      setSelected(null);
      setConfigValues({});
      onClose();
    } catch (err) {
      toast.error('등록 실패', formatApiError(err, '저장 중 오류가 발생했습니다.'));
    } finally {
      setSaving(false);
    }
  };

  const handleBack = () => {
    setSelected(null);
    setConfigValues({});
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" onClick={onClose}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId} className="bg-card border border-border rounded-md shadow-card w-full max-w-3xl mx-4" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border">
          <h2 id={titleId} className="text-lg font-semibold">
            {editingAddon ? `Edit: ${editingAddon.name}` : selected ? selected.name : 'Add Health Check'}
          </h2>
          <button onClick={onClose} aria-label="닫기" className="p-2 hover:bg-secondary rounded-lg transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-6 py-5">
          {!selected && !editingAddon ? (
            /* ── Step 1: Type selection ── */
            <div className="space-y-5">
              {ADDON_TEMPLATES.map((group) => (
                <div key={group.label}>
                  <h3 className="text-sm font-semibold text-muted-foreground mb-2">
                    {group.label}
                  </h3>
                  <div className="grid grid-cols-2 gap-2">
                    {group.items.map((tpl) => (
                      <button
                        key={tpl.type}
                        onClick={() => handleSelect(tpl)}
                        title={tpl.description}
                        aria-label={`${tpl.name} — ${tpl.description}`}
                        className="flex items-center gap-2.5 p-3 rounded-xl border border-border hover:border-primary/40 hover:bg-primary/5 transition-colors text-left"
                      >
                        <AddonTemplateIcon type={tpl.type} icon={tpl.icon} />
                        <span className="text-sm font-medium">{tpl.name}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            /* ── Step 2: Config fields ── */
            <div className="space-y-4">
              <div className="flex items-center gap-3 p-3 bg-secondary/50 rounded-xl">
                <AddonTemplateIcon type={(currentTemplate || editingAddon)?.type ?? ''} icon={(currentTemplate || editingAddon)?.icon ?? ''} />
                <div className="flex items-center gap-1">
                  <span className="text-sm font-medium">{(currentTemplate || editingAddon)?.name}</span>
                  {(currentTemplate || editingAddon)?.description && (
                    <InfoHint label={(currentTemplate || editingAddon)?.name} text={(currentTemplate || editingAddon)?.description ?? ''} />
                  )}
                </div>
              </div>

              {currentTemplate && currentTemplate.configFields.length > 0 ? (
                currentTemplate.configFields.map((field) => (
                  <div key={field.key}>
                    <label className="block text-sm font-medium mb-1">
                      {field.label}
                      {field.required && <span className="text-status-critical ml-1">*</span>}
                    </label>
                    <input
                      type={field.key.includes('token') || field.key.includes('password') ? 'password' : 'text'}
                      value={configValues[field.key] ?? ''}
                      onChange={(e) => setConfigValues({ ...configValues, [field.key]: e.target.value })}
                      placeholder={field.placeholder}
                      className="w-full px-3 py-2 bg-secondary border border-border rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-primary/50"
                    />
                  </div>
                ))
              ) : (
                <p className="text-sm text-muted-foreground">
                  No additional configuration needed. Uses in-cluster K8s API.
                </p>
              )}

              <div className="flex gap-3 pt-2">
                <button
                  onClick={editingAddon ? onClose : handleBack}
                  className="flex-1 px-4 py-2 text-sm font-medium bg-secondary hover:bg-secondary/80 border border-border rounded-lg transition-colors"
                >
                  {editingAddon ? 'Cancel' : 'Back'}
                </button>
                <button
                  onClick={handleSubmit}
                  disabled={saving}
                  className="flex-1 px-4 py-2 text-sm font-medium bg-primary hover:bg-primary/90 text-primary-foreground rounded-lg transition-colors disabled:opacity-40"
                >
                  {saving ? 'Saving...' : editingAddon ? 'Save' : 'Add Check'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
