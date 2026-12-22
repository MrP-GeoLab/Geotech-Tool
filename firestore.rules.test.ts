/**
 * Security Rules Verification Specification for Geotechnical Installation Tool.
 *
 * Documents the expected allow/deny matrix for Firestore rules covering:
 *  - /users/{userId}
 *  - /users/{userId}/projects/{projectId}
 *  - /users/{userId}/projects/{projectId}/modules/{moduleId}
 *
 * Designed for execution against the Firebase Emulator Suite with
 * @firebase/rules-unit-testing when local emulator testing is run.
 */

export interface RuleScenario {
  id: string;
  description: string;
  actor: 'anonymous' | 'owner_verified' | 'owner_unverified' | 'other_user_verified';
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  expected: 'ALLOW' | 'DENY';
}

export const FIRESTORE_RULE_SCENARIOS: RuleScenario[] = [
  {
    id: 'deny-anon-read-project',
    description: 'Anonymous user cannot read any project document',
    actor: 'anonymous',
    operation: 'get',
    path: '/users/userA/projects/proj-1',
    expected: 'DENY',
  },
  {
    id: 'deny-unverified-create-profile',
    description: 'Authenticated user with unverified email cannot create profile',
    actor: 'owner_unverified',
    operation: 'create',
    path: '/users/userA',
    expected: 'DENY',
  },
  {
    id: 'deny-user-list-enumeration',
    description: 'Authenticated user cannot list /users collection',
    actor: 'owner_verified',
    operation: 'list',
    path: '/users',
    expected: 'DENY',
  },
  {
    id: 'deny-cross-user-read-project',
    description: 'Other verified user cannot read userA projects',
    actor: 'other_user_verified',
    operation: 'get',
    path: '/users/userA/projects/proj-1',
    expected: 'DENY',
  },
  {
    id: 'deny-cross-user-list-modules',
    description: 'Other verified user cannot list userA project modules',
    actor: 'other_user_verified',
    operation: 'list',
    path: '/users/userA/projects/proj-1/modules',
    expected: 'DENY',
  },
  {
    id: 'allow-owner-create-profile',
    description: 'Verified owner can create own profile with serverTimestamp()',
    actor: 'owner_verified',
    operation: 'create',
    path: '/users/userA',
    expected: 'ALLOW',
  },
  {
    id: 'allow-owner-create-project',
    description: 'Verified owner with existing profile can create valid CloudProject',
    actor: 'owner_verified',
    operation: 'create',
    path: '/users/userA/projects/proj-1',
    expected: 'ALLOW',
  },
  {
    id: 'deny-owner-orphan-module',
    description: 'Verified owner cannot create module under nonexistent parent project',
    actor: 'owner_verified',
    operation: 'create',
    path: '/users/userA/projects/missing-proj/modules/boreholes',
    expected: 'DENY',
  },
  {
    id: 'deny-owner-unknown-module-id',
    description: 'Verified owner cannot create module with disallowed moduleId',
    actor: 'owner_verified',
    operation: 'create',
    path: '/users/userA/projects/proj-1/modules/arbitrary_data',
    expected: 'DENY',
  },
  {
    id: 'allow-owner-create-module',
    description: 'Verified owner can create allowed module under owned parent project',
    actor: 'owner_verified',
    operation: 'create',
    path: '/users/userA/projects/proj-1/modules/boreholes',
    expected: 'ALLOW',
  },
  {
    id: 'deny-owner-mutate-immutable-ownerId',
    description: 'Verified owner cannot mutate ownerId or createdAt during update',
    actor: 'owner_verified',
    operation: 'update',
    path: '/users/userA/projects/proj-1',
    expected: 'DENY',
  },
  {
    id: 'allow-owner-delete-module-and-project',
    description: 'Verified owner can delete own project and modules',
    actor: 'owner_verified',
    operation: 'delete',
    path: '/users/userA/projects/proj-1',
    expected: 'ALLOW',
  },
];
