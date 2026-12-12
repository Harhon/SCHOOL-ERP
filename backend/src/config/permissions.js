const ROLE_PERMISSIONS = {
  SUPERADMIN: [
    'branches:read',
    'branches:write',
    'academic_years:read',
    'academic_years:write',
    'classes:read',
    'classes:write',
    'sections:read',
    'sections:write',
    'students:read',
    'students:write',
    'parents:read',
    'parents:write',
    'transport:read',
    'transport:write',
  ],
  BRANCH_ADMIN: [
    'academic_years:read',
    'academic_years:write',
    'classes:read',
    'classes:write',
    'sections:read',
    'sections:write',
    'students:read',
    'students:write',
    'parents:read',
    'parents:write',
    'transport:read',
  ],
  SUB_ADMIN: [
    'academic_years:read',
    'classes:read',
    'sections:read',
    'students:read',
    'students:write',
    'parents:read',
    'transport:read',
  ],
  PARENT: [
    'children:read',
    'transport_own:read',
  ],
};

function permissionsFor(role) {
  return ROLE_PERMISSIONS[role] ? [...ROLE_PERMISSIONS[role]] : [];
}

module.exports = { ROLE_PERMISSIONS, permissionsFor };
