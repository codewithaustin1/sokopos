import React, { useState, useEffect } from 'react';
import {
  Users,
  UserPlus,
  Shield,
  Building2,
  Trash2,
  Edit2,
  Lock,
  AlertCircle,
  X,
  Loader2,
  Star,
  RefreshCw,
} from 'lucide-react';
import { usePos } from '../context/PosContext';
import { Cashier } from '../types';
import { RolePrivilegesPanel } from './RolePrivilegesPanel';
import { UserAvatar } from './common/UserAvatar';
import { AvatarPersonalizationPicker } from './common/AvatarPersonalizationPicker';
import {
  DEFAULT_AVATAR_COLOR,
  deriveInitials,
  normalizeAvatarColorClass,
  sanitizeDisplayName,
} from '../utils/avatarConfig';
import { deleteR2Object } from '../lib/r2StorageService';
import {
  FlipList,
  FlipItem,
  FlipTableBody,
  FlipTableRow,
  ModalOverlay,
} from './common/MotionPrimitives';
import {
  isQuotaAtOrAboveLimit,
  getRequiredTierForStaffCount,
} from '../utils/subscriptionEntitlements';
import { isSuperAdminEmail } from '../data/initialData';

export const StaffManagementView: React.FC = () => {
  const {
    currentUser,
    currentBusiness,
    systemUsers,
    allSystemUsers,
    createSystemUser,
    updateSystemUser,
    deleteSystemUser,
    locations,
    isSuperAdmin,
    openBusinessSettings,
    appointedDemoCashierId,
    appointDemoCashier,
    refreshTenantStaff,
    isStaffLoading,
    entitlements,
    openUpgradePrompt,
    isDemoSession,
  } = usePos();

  useEffect(() => {
    refreshTenantStaff(false).catch(() => {});
  }, [refreshTenantStaff]);

  const isOwnerOrAdmin = currentUser.role === 'business_owner' || isSuperAdmin;

  const [activeStaffSubTab, setActiveStaffSubTab] = useState<'users' | 'privileges'>('users');
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<Cashier | null>(null);

  // Form fields
  const [name, setName] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [avatarColor, setAvatarColor] = useState(DEFAULT_AVATAR_COLOR);
  const [avatarUrl, setAvatarUrl] = useState('');
  const [avatarR2Key, setAvatarR2Key] = useState('');
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [role, setRole] = useState<Cashier['role']>('cashier');
  const [username, setUsername] = useState('');
  const [pin, setPin] = useState('');
  const [code, setCode] = useState('');
  const [assignedLocationId, setAssignedLocationId] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const initialR2KeyRef = React.useRef('');
  const didSaveRef = React.useRef(false);

  const maxStaff = isSuperAdmin ? -1 : entitlements.limits.maxStaffUsers;
  const isAtStaffLimit = isQuotaAtOrAboveLimit(systemUsers.length, maxStaff);
  const canCustomizeRbac = isSuperAdmin || entitlements.capabilities.granularRbac;

  const openAddModal = () => {
    if (!isSuperAdmin && maxStaff > 0 && systemUsers.length >= maxStaff) {
      openUpgradePrompt({
        title: 'Staff Account Limit Reached',
        description: `Your ${entitlements.tierName} plan supports up to ${maxStaff} staff ${
          maxStaff === 1 ? 'account' : 'accounts'
        }. Existing staff remain active, and upgrading adds more team seats.`,
        requiredTier: getRequiredTierForStaffCount(systemUsers.length + 1),
        featureLabel: 'Additional Staff Seats',
        quotaMetric: {
          label: 'Staff Accounts',
          used: systemUsers.length,
          limit: maxStaff,
        },
      });
      return;
    }
    didSaveRef.current = false;
    initialR2KeyRef.current = '';
    setName('');
    setDisplayName('');
    setAvatarColor(DEFAULT_AVATAR_COLOR);
    setAvatarUrl('');
    setAvatarR2Key('');
    setIsUploadingPhoto(false);
    setRole('cashier');
    setUsername('');
    setPin('');
    setCode(`#${Math.floor(1000 + Math.random() * 9000)}`);
    setAssignedLocationId(locations[0]?.id || '');
    setEditingUser(null);
    setFormError(null);
    setIsAddModalOpen(true);
  };

  const openEditModal = (user: Cashier) => {
    const savedKey = user.avatarR2Key || '';
    didSaveRef.current = false;
    initialR2KeyRef.current = savedKey;
    setEditingUser(user);
    setName(user.name);
    setDisplayName(user.displayName || '');
    setAvatarColor(normalizeAvatarColorClass(user.avatarColor));
    setAvatarUrl(user.avatarUrl || '');
    setAvatarR2Key(savedKey);
    setIsUploadingPhoto(false);
    setRole(user.role);
    setUsername(user.username || '');
    setPin(user.pin.startsWith('$2') || user.pin.includes('•') || user.pin.startsWith('[') ? '' : user.pin);
    setCode(user.code);
    setAssignedLocationId(user.assignedLocationId || '');
    setFormError(null);
    setIsAddModalOpen(true);
  };

  const handleCloseModal = () => {
    if (isSubmitting || isUploadingPhoto) return;
    if (
      !didSaveRef.current &&
      avatarR2Key &&
      avatarR2Key !== initialR2KeyRef.current &&
      currentBusiness?.id &&
      !isDemoSession &&
      editingUser?.id
    ) {
      void deleteR2Object({
        scope: 'avatar',
        businessId: currentBusiness.id,
        subjectId: editingUser.id,
        objectKey: avatarR2Key,
      });
    }
    setIsAddModalOpen(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isUploadingPhoto) return;
    setFormError(null);
    if (!name.trim()) return;
    if (!editingUser && !pin.trim()) return;

    // Edge Case 3: Shared logins are prohibited, as they render attribution meaningless
    const cleanUsername = (username.trim() || name.toLowerCase().replace(/\s+/g, '.')).toLowerCase();
    const GENERIC_PROHIBITED = ['cashier', 'shared', 'pos', 'terminal', 'till', 'store', 'user', 'staff', 'counter', 'operator', 'guest', 'general'];
    if (GENERIC_PROHIBITED.includes(cleanUsername) || GENERIC_PROHIBITED.includes(name.trim().toLowerCase())) {
      setFormError(
        `Shared logins are prohibited: Generic identity "${cleanUsername}" is forbidden. Attribution requires real operator names and individual accounts.`
      );
      return;
    }

    const existingUserWithSameUsername = allSystemUsers.find(
      (u) => (!editingUser || u.id !== editingUser.id) && u.username?.trim().toLowerCase() === cleanUsername
    );
    if (existingUserWithSameUsername) {
      setFormError(
        `Username "${cleanUsername}" is already assigned to ${existingUserWithSameUsername.name}. No two staff members in SokoPoS can share a username.`
      );
      return;
    }

    const cleanCodeInput = code.trim().toLowerCase().replace(/^#/, '');
    if (cleanCodeInput) {
      const existingUserWithSameCode = allSystemUsers.find(
        (u) => (!editingUser || u.id !== editingUser.id) && u.code?.trim().toLowerCase().replace(/^#/, '') === cleanCodeInput
      );
      if (existingUserWithSameCode) {
        setFormError(
          `Staff ID "${code.trim()}" is already assigned to ${existingUserWithSameCode.name}. No two staff members in SokoPoS can share a Staff ID.`
        );
        return;
      }
    }

    const cleanDisplayName = sanitizeDisplayName(displayName);
    const cleanAvatarColor = normalizeAvatarColorClass(avatarColor);
    const cleanAvatarUrl = avatarUrl.trim();
    const cleanAvatarR2Key = avatarR2Key.trim();
    const initials = deriveInitials(cleanDisplayName || name.trim(), 'ST');

    setIsSubmitting(true);
    try {
      let ok = false;
      if (editingUser) {
        const updates: Partial<Cashier> = {
          name: name.trim(),
          displayName: cleanDisplayName,
          initials,
          role,
          username: cleanUsername,
          code: code.trim(),
          avatarColor: cleanAvatarColor,
          avatarUrl: cleanAvatarUrl,
          avatarR2Key: cleanAvatarR2Key,
          assignedLocationId: assignedLocationId || '',
        };
        if (pin.trim()) {
          updates.pin = pin.trim();
        }
        ok = await updateSystemUser(editingUser.id, updates);
      } else {
        ok = await createSystemUser({
          name: name.trim(),
          displayName: cleanDisplayName,
          initials,
          code: code.trim() || `#${Math.floor(1000 + Math.random() * 9000)}`,
          username: cleanUsername,
          pin: pin.trim(),
          role,
          avatarColor: cleanAvatarColor,
          avatarUrl: cleanAvatarUrl,
          avatarR2Key: cleanAvatarR2Key,
          shiftStartedAt: new Date().toISOString(),
          assignedLocationId: assignedLocationId || '',
        });
      }
      if (ok) {
        didSaveRef.current = true;
        if (
          initialR2KeyRef.current &&
          initialR2KeyRef.current !== cleanAvatarR2Key &&
          currentBusiness?.id &&
          !isDemoSession &&
          editingUser?.id
        ) {
          void deleteR2Object({
            scope: 'avatar',
            businessId: currentBusiness.id,
            subjectId: editingUser.id,
            objectKey: initialR2KeyRef.current,
          });
        }
        setIsAddModalOpen(false);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOwnerOrAdmin) {
    return (
      <div className="flex-1 flex items-center justify-center bg-slate-100 p-6">
        <div className="bg-white max-w-md w-full p-8 rounded-2xl border border-slate-200 shadow-xl text-center space-y-3">
          <div className="w-12 h-12 bg-red-100 text-red-600 rounded-full flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-black text-slate-800">Owner Access Required</h2>
          <p className="text-xs text-slate-500 leading-relaxed">
            Only authenticated business owners or platform administrators can manage system users. You are currently authenticated as{' '}
            <span className="font-bold text-slate-700">{currentUser.name} ({currentUser.role})</span>.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col bg-slate-100 overflow-y-auto">
      {/* Header */}
      <div className="bg-white border-b border-slate-200 px-6 py-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 shrink-0 shadow-2xs">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-black text-slate-800">
              {activeStaffSubTab === 'users' ? 'System Users & Staff Accounts' : 'Role Privileges & Access Control'}
            </h2>
            <span className="bg-blue-100 text-blue-800 text-[11px] font-bold px-2 py-0.5 rounded-full">
              {currentBusiness.name}
            </span>
            {maxStaff > 0 && (
              <span className="text-[11px] font-mono tabular-nums font-semibold text-slate-600 bg-slate-100 px-2 py-0.5 rounded-full">
                {systemUsers.length} / {maxStaff} seats
              </span>
            )}
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            {activeStaffSubTab === 'users'
              ? 'Assign credentials and branch permissions. System users are strictly scoped to this business tenant.'
              : 'Configure granular live permissions for each staff role. Changes take immediate effect as soon as you click Save.'}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => refreshTenantStaff(true)}
            disabled={isStaffLoading}
            className="p-2.5 bg-white hover:bg-slate-50 text-slate-600 rounded-xl border border-slate-200 transition cursor-pointer disabled:opacity-50"
            title="Refresh staff accounts from cloud"
          >
            <RefreshCw className={`w-4 h-4 ${isStaffLoading ? 'animate-spin text-blue-600' : ''}`} />
          </button>
          {activeStaffSubTab === 'users' ? (
            <>
              <button
                onClick={() => setActiveStaffSubTab('privileges')}
                className="bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold text-xs px-3.5 py-2.5 rounded-xl transition flex items-center justify-center gap-1.5 cursor-pointer border border-indigo-200 shadow-2xs"
                title="Manage Live Role Privileges"
              >
                <Shield className="w-4 h-4 text-indigo-600" />
                <span>Manage Role Privileges</span>
                {!canCustomizeRbac && <Lock className="w-3.5 h-3.5 text-indigo-500" />}
              </button>
              <button
                onClick={() => openBusinessSettings('profile')}
                className="bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs px-3.5 py-2.5 rounded-xl transition flex items-center justify-center gap-1.5 cursor-pointer border border-slate-300 shadow-2xs"
              >
                <Building2 className="w-4 h-4 text-blue-600" />
                <span>Business Profile & Branches</span>
              </button>
              <button
                onClick={openAddModal}
                className="bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs px-4 py-2.5 rounded-xl shadow-xs transition flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {isAtStaffLimit ? <Lock className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
                <span>Provision System User</span>
              </button>
            </>
          ) : (
            <>
              <button
                onClick={() => setActiveStaffSubTab('users')}
                className="bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs px-3.5 py-2.5 rounded-xl transition flex items-center justify-center gap-1.5 cursor-pointer border border-slate-300 shadow-2xs"
              >
                <Users className="w-4 h-4 text-blue-600" />
                <span>Active Users ({systemUsers.length})</span>
              </button>
              <button
                onClick={openAddModal}
                className="bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs px-4 py-2.5 rounded-xl shadow-xs transition flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {isAtStaffLimit ? <Lock className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
                <span>Provision System User</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Sub-Navigation Navigation Tabs */}
      <div className="bg-white border-b border-slate-200 px-6 py-2.5 flex items-center justify-between gap-3 shadow-2xs">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setActiveStaffSubTab('users')}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
              activeStaffSubTab === 'users'
                ? 'bg-blue-600 text-white shadow-2xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200 border border-slate-200'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Active System Users</span>
            <span
              className={`text-[10px] font-black px-1.5 py-0.5 rounded-full ${
                activeStaffSubTab === 'users' ? 'bg-blue-700 text-white' : 'bg-slate-200 text-slate-700'
              }`}
            >
              {systemUsers.length}
            </span>
          </button>

          <button
            onClick={() => setActiveStaffSubTab('privileges')}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
              activeStaffSubTab === 'privileges'
                ? 'bg-blue-600 text-white shadow-2xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200 border border-slate-200'
            }`}
          >
            <Shield className={`w-3.5 h-3.5 ${activeStaffSubTab === 'privileges' ? 'text-amber-300' : 'text-indigo-600'}`} />
            <span>Role Privileges & Access Control</span>
            {!canCustomizeRbac && (
              <Lock className={`w-3.5 h-3.5 ${activeStaffSubTab === 'privileges' ? 'text-white/80' : 'text-slate-400'}`} />
            )}
          </button>
        </div>

        <div className="hidden sm:flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span>Takes immediate effect on Save</span>
        </div>
      </div>

      {/* Main Content Area */}
      {activeStaffSubTab === 'users' ? (
        <div className="p-3.5 sm:p-6 space-y-4 sm:space-y-6 pb-20 md:pb-8">
          {/* Users Container */}
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
          <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
            <h3 className="font-bold text-sm text-slate-800">
              Active System Users ({systemUsers.length})
            </h3>
            <span className="text-xs text-slate-400">
              Owner:{' '}
              <span className="font-bold text-slate-700">
                {isSuperAdminEmail(currentBusiness.ownerEmail)
                  ? 'support@sokopos.co.ke'
                  : currentBusiness.ownerEmail}
              </span>
            </span>
          </div>

          {/* Mobile User Cards (< md) */}
          <div className="md:hidden">
            {systemUsers.length === 0 ? (
              <div className="p-6 text-center text-slate-400 text-xs">No users created yet.</div>
            ) : (
              <FlipList className="divide-y divide-slate-100">
              {systemUsers.map((user) => {
                const branch = locations.find((l) => l.id === user.assignedLocationId);
                const isAppointed = user.id === appointedDemoCashierId;
                const isProtectedOwner =
                  user.id.startsWith('user-owner-') ||
                  user.role === 'business_owner' ||
                  currentUser?.id === user.id ||
                  currentUser?.username === user.username;
                return (
                  <FlipItem key={user.id} className="p-4 flex flex-col gap-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <UserAvatar
                          name={user.name}
                          displayName={user.displayName}
                          initials={user.initials}
                          avatarUrl={user.avatarUrl}
                          avatarColor={user.avatarColor}
                          size="md"
                          roundedClassName="rounded-full"
                          className="shadow-2xs"
                        />
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 text-xs truncate">
                            {user.displayName || user.name}
                          </div>
                          {user.displayName && user.displayName.trim() !== user.name && (
                            <div className="text-[11px] text-slate-500 truncate">
                              Official: {user.name}
                            </div>
                          )}
                          <div className="text-[11px] text-slate-400">
                            Username: <span className="font-mono font-bold text-slate-700">{user.username || user.code}</span>
                          </div>
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <span
                          className={`font-bold text-[10px] uppercase px-2 py-0.5 rounded-full shrink-0 ${
                            user.role === 'business_owner'
                              ? 'bg-indigo-100 text-indigo-800'
                              : user.role === 'manager'
                              ? 'bg-purple-100 text-purple-800'
                              : user.role === 'supervisor'
                              ? 'bg-blue-100 text-blue-800'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {user.role.replace('_', ' ')}
                        </span>
                        {isSuperAdmin && isAppointed && (
                          <span className="flex items-center gap-1 text-[9px] font-bold text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded">
                            <Star className="w-2.5 h-2.5 fill-amber-500 text-amber-500" /> Demo Appointed
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-xs bg-slate-50 p-2 rounded-lg text-slate-600">
                      <div>
                        Branch: <strong className="text-slate-800">{branch?.name || 'All Branches'}</strong>
                      </div>
                      <div className="flex items-center gap-1 text-[10px] text-emerald-700 font-bold">
                        <Shield className="w-3 h-3" /> PIN Protected
                      </div>
                    </div>

                    {/* Appointed demo profile toggle in mobile (Super Admin only) */}
                    {isSuperAdmin &&
                      (isAppointed ? (
                        <div className="flex items-center justify-between text-xs bg-amber-50/80 border border-amber-200 p-2 rounded-lg text-amber-900">
                          <div className="flex items-center gap-1.5 font-bold">
                            <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                            <span>Appointed Demo Profile</span>
                          </div>
                          <span className="text-[10px] bg-amber-200/80 text-amber-900 font-bold px-1.5 py-0.5 rounded">
                            Active Prefill
                          </span>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => appointDemoCashier(user.id)}
                          className="w-full py-1.5 px-2 bg-slate-50 hover:bg-amber-50 text-slate-600 hover:text-amber-800 border border-slate-200 hover:border-amber-300 font-bold text-[11px] rounded-lg transition flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Star className="w-3.5 h-3.5 text-slate-400" />
                          <span>Appoint for Public Demo Prefill</span>
                        </button>
                      ))}

                    <div className="flex items-center justify-end gap-2 pt-1 border-t border-slate-100 text-xs">
                      <button
                        onClick={() => openEditModal(user)}
                        className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-lg flex items-center gap-1.5 transition cursor-pointer"
                      >
                        <Edit2 className="w-3.5 h-3.5 text-blue-600" />
                        <span>Edit</span>
                      </button>
                      <button
                        onClick={() => deleteSystemUser(user.id)}
                        disabled={isProtectedOwner}
                        title={isProtectedOwner ? 'Primary owner account cannot be deleted' : 'Delete User'}
                        className={`px-3 py-1.5 font-bold rounded-lg flex items-center gap-1.5 transition ${
                          isProtectedOwner
                            ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
                            : 'bg-red-50 hover:bg-red-100 text-red-700 cursor-pointer'
                        }`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete</span>
                      </button>
                    </div>
                  </FlipItem>
                );
              })}
              </FlipList>
            )}
          </div>

          {/* Desktop Table (md and up) */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-400 font-bold border-b border-slate-100">
                <tr>
                  <th className="py-3 px-6">User</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Login Username</th>
                  <th className="py-3 px-4">Terminal PIN</th>
                  <th className="py-3 px-4">Assigned Branch</th>
                  {isSuperAdmin && <th className="py-3 px-4 text-center">Demo Status</th>}
                  <th className="py-3 px-6 text-right">Actions</th>
                </tr>
              </thead>
              <FlipTableBody className="divide-y divide-slate-100">
                {systemUsers.map((user) => {
                  const branch = locations.find((l) => l.id === user.assignedLocationId);
                  const isAppointed = user.id === appointedDemoCashierId;
                  const isProtectedOwner =
                    user.id.startsWith('user-owner-') ||
                    user.role === 'business_owner' ||
                    currentUser?.id === user.id ||
                    currentUser?.username === user.username;
                  return (
                    <FlipTableRow key={user.id} className="hover:bg-slate-50/80 transition">
                      <td className="py-4 px-6">
                        <div className="flex items-center gap-3 min-w-0">
                          <UserAvatar
                            name={user.name}
                            displayName={user.displayName}
                            initials={user.initials}
                            avatarUrl={user.avatarUrl}
                            avatarColor={user.avatarColor}
                            size="md"
                            roundedClassName="rounded-full"
                            className="shadow-2xs"
                          />
                          <div className="min-w-0">
                            <div className="font-bold text-slate-800 truncate">
                              {user.displayName || user.name}
                            </div>
                            <div className="text-[11px] text-slate-400 truncate">
                              Code: {user.code}
                              {user.displayName && user.displayName.trim() !== user.name
                                ? ` · Official: ${user.name}`
                                : ''}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-4 px-4">
                        <span
                          className={`font-bold text-[10px] uppercase px-2 py-0.5 rounded-full ${
                            user.role === 'business_owner'
                              ? 'bg-indigo-100 text-indigo-800'
                              : user.role === 'manager'
                              ? 'bg-purple-100 text-purple-800'
                              : user.role === 'supervisor'
                              ? 'bg-blue-100 text-blue-800'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {user.role.replace('_', ' ')}
                        </span>
                      </td>
                      <td className="py-4 px-4 font-mono font-bold text-slate-700">
                        {user.username || user.code}
                      </td>
                      <td className="py-4 px-4 font-mono text-slate-500 text-xs">
                        <span className="tracking-widest font-bold">••••</span>
                      </td>
                      <td className="py-4 px-4 text-slate-700 font-medium">
                        {branch?.name || 'All Store Branches'}
                      </td>
                      {isSuperAdmin && (
                        <td className="py-4 px-4 text-center">
                          {isAppointed ? (
                            <span
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300 shadow-2xs"
                              title="This cashier profile is prefilled on the Try Live Demo login interface"
                            >
                              <Star className="w-3 h-3 fill-amber-500 text-amber-500" />
                              Appointed Demo Profile
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => appointDemoCashier(user.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-bold text-slate-500 hover:text-amber-800 hover:bg-amber-50 border border-slate-200 hover:border-amber-300 transition cursor-pointer"
                              title="Appoint this cashier profile to be prefilled for public live demo visitors"
                            >
                              <Star className="w-3 h-3 text-slate-400" />
                              Appoint for Demo
                            </button>
                          )}
                        </td>
                      )}
                      <td className="py-4 px-6 text-right space-x-2">
                        <button
                          onClick={() => openEditModal(user)}
                          className="p-1.5 text-slate-400 hover:text-blue-600 rounded-lg hover:bg-slate-100 transition cursor-pointer"
                          title="Edit User"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => deleteSystemUser(user.id)}
                          disabled={isProtectedOwner}
                          className={`p-1.5 rounded-lg transition ${
                            isProtectedOwner
                              ? 'text-slate-300 cursor-not-allowed'
                              : 'text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer'
                          }`}
                          title={
                            isProtectedOwner
                              ? 'Primary owner account cannot be deleted'
                              : 'Delete User (Safeguard Protected)'
                          }
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </FlipTableRow>
                  );
                })}
              </FlipTableBody>
            </table>
          </div>
        </div>
      </div>
    ) : (
      <div className="p-3.5 sm:p-6 pb-20 md:pb-8">
        <RolePrivilegesPanel />
      </div>
    )}

      {/* Add / Edit System User Modal */}
      <ModalOverlay
        isOpen={isAddModalOpen}
        onBackdropClick={handleCloseModal}
      >
          <div className="bg-white w-full max-w-lg rounded-2xl shadow-2xl overflow-hidden border border-slate-200 max-h-[90vh] flex flex-col">
            <div className="bg-slate-900 px-6 py-4 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-blue-400" />
                <h3 className="font-black text-sm">
                  {editingUser ? 'Edit System User' : 'Create New System User'}
                </h3>
              </div>
              <button
                type="button"
                onClick={handleCloseModal}
                disabled={isSubmitting || isUploadingPhoto}
                className="text-slate-400 hover:text-white p-1 disabled:opacity-50"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-3.5 text-xs overflow-y-auto modal-scrollbar">
              {formError && (
                <div className="bg-red-50 border border-red-200 text-red-700 p-3 rounded-xl flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span className="leading-snug">{formError}</span>
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-700 mb-1">Full Name *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Mary Aoko"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-none focus:border-blue-600 font-medium"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Role *</label>
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value as any)}
                    disabled={Boolean(editingUser?.id?.startsWith('user-owner-'))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-none focus:border-blue-600 font-bold bg-white disabled:bg-slate-50 disabled:text-slate-500"
                  >
                    <option value="cashier">Cashier</option>
                    <option value="supervisor">Supervisor</option>
                    <option value="manager">Store Manager</option>
                    <option value="inventory_clerk">Inventory Clerk</option>
                    {(isSuperAdmin || editingUser?.role === 'business_owner') && (
                      <option value="business_owner">Business Owner</option>
                    )}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Employee Code</label>
                  <input
                    type="text"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="#8845"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-none focus:border-blue-600 font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Login Username *</label>
                  <input
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="mary.aoko"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-none focus:border-blue-600 font-mono"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {editingUser ? 'New 4-Digit PIN (optional)' : '4-Digit PIN *'}
                  </label>
                  <input
                    type="password"
                    maxLength={4}
                    required={!editingUser}
                    value={pin}
                    onChange={(e) => setPin(e.target.value)}
                    placeholder={editingUser ? 'Leave blank to keep current' : '1234'}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-none focus:border-blue-600 font-mono tracking-widest"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Assigned Store Branch</label>
                <select
                  value={assignedLocationId}
                  onChange={(e) => setAssignedLocationId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-none focus:border-blue-600 font-medium bg-white"
                >
                  <option value="">All Branches</option>
                  {locations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.name} ({loc.city})
                    </option>
                  ))}
                </select>
              </div>

              <AvatarPersonalizationPicker
                compact
                officialName={name.trim() || editingUser?.name || 'Staff Member'}
                displayName={displayName}
                onDisplayNameChange={setDisplayName}
                avatarColor={avatarColor}
                onAvatarColorChange={setAvatarColor}
                avatarUrl={avatarUrl}
                avatarR2Key={avatarR2Key}
                businessId={currentBusiness?.id}
                subjectId={editingUser?.id || 'new-staff'}
                isDemoMode={isDemoSession}
                allowPhotoUpload={Boolean(editingUser && currentBusiness?.id && !isDemoSession)}
                onAvatarUploaded={({ publicUrl, objectKey }) => {
                  setAvatarUrl(publicUrl);
                  setAvatarR2Key(objectKey);
                }}
                onAvatarRemoved={() => {
                  setAvatarUrl('');
                  setAvatarR2Key('');
                }}
                onUploadStateChange={setIsUploadingPhoto}
                disabled={isSubmitting}
              />

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={handleCloseModal}
                  disabled={isSubmitting || isUploadingPhoto}
                  className="px-4 py-2 font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || isUploadingPhoto}
                  className="bg-blue-600 hover:bg-blue-700 text-white font-bold px-4 py-2 rounded-xl transition shadow-xs cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                >
                  {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>
                    {isUploadingPhoto
                      ? 'Uploading Photo...'
                      : isSubmitting
                      ? 'Hashing & Saving...'
                      : editingUser
                      ? 'Save Changes'
                      : 'Create User'}
                  </span>
                </button>
              </div>
            </form>
          </div>
      </ModalOverlay>
    </div>
  );
};
