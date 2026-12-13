export function isValidEmail(email: string): boolean {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
  }
  
  export function getPasswordChecks(password: string) {
    return {
      minLength: password.length >= 8,
      uppercase: /[A-Z]/.test(password),
      lowercase: /[a-z]/.test(password),
      number: /[0-9]/.test(password),
      special: /[^A-Za-z0-9\s]/.test(password),
    }
  }
  
  export function getPasswordScore(password: string): number {
    return Object.values(getPasswordChecks(password))
      .filter(Boolean).length
  }
  
  export function isStrongPassword(password: string): boolean {
    return getPasswordScore(password) === 5
  }
  
  export function getAuthError(
    error: unknown,
    ro: boolean,
  ): string {
    const code =
      typeof error === 'object' &&
      error !== null &&
      'code' in error
        ? error.code
        : undefined
  
    switch (code) {
      case 'invalid_credentials':
        return ro
          ? 'Adresa de e-mail sau parola este incorectă.'
          : 'Incorrect email address or password.'
  
      case 'email_not_confirmed':
        return ro
          ? 'Confirmă mai întâi adresa de e-mail.'
          : 'Please confirm your email address first.'
  
      case 'email_address_invalid':
        return ro
          ? 'Adresa de e-mail nu este acceptată.'
          : 'This email address is not accepted.'
  
      case 'email_address_not_authorized':
        return ro
          ? 'Adresa de e-mail nu este autorizată.'
          : 'This email address is not authorized.'
  
      case 'weak_password':
        return ro
          ? 'Parola nu respectă cerințele de securitate.'
          : 'The password does not meet security requirements.'
  
      case 'signup_disabled':
        return ro
          ? 'Înregistrarea este momentan indisponibilă.'
          : 'Registration is currently unavailable.'
  
      case 'over_email_send_rate_limit':
      case 'over_request_rate_limit':
        return ro
          ? 'Prea multe încercări. Încearcă mai târziu.'
          : 'Too many attempts. Try again later.'
  
      case 'same_password':
        return ro
          ? 'Alege o parolă diferită de cea anterioară.'
          : 'Choose a different password.'
  
      default:
        return ro
          ? 'Operațiunea nu a reușit. Încearcă din nou.'
          : 'The operation failed. Please try again.'
    }
  }