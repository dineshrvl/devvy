import { useSyncExternalStore } from 'react';
import { getSecretStatus, subscribeSecretStatus, type SecretStatus } from '~/core/secretValues';

/** Where secret variable values are kept now, and whether they are loaded (state/secrets.ts). */
export const useSecretStatus = (): SecretStatus => useSyncExternalStore(subscribeSecretStatus, getSecretStatus, getSecretStatus);
