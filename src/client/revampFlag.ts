/** The Today revamp: on in production builds (.env.production), opt-in for local dev (VITE_ENABLE_REVAMP=true) */
export const REVAMP_ENABLED = import.meta.env.VITE_ENABLE_REVAMP === 'true'
