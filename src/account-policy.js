// Mirrors the cloud Worker's username and new-password policy.
// The server is authoritative; client-side checks provide immediate feedback.
export const USERNAME_RULE='Username must be 3–80 characters: letters, digits, dot, underscore, @, or hyphen (no spaces).';
export const PASSWORD_RULE='Password must be at least 8 characters and at most 256 UTF-8 bytes.';
const bytes=value=>new TextEncoder().encode(value).length;
export const validUsername=name=>typeof name==='string'&&/^[A-Za-z0-9._@-]{3,80}$/.test(name);
export const validNewPassword=password=>typeof password==='string'&&Array.from(password).length>=8&&bytes(password)<=256;
export const validLoginPassword=password=>typeof password==='string'&&password.length>0&&bytes(password)<=256;

export const EMAIL_RULE='Enter a valid email address.';
export const validEmail=email=>typeof email==='string'&&email.length<=254&&/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/.test(email)&&!email.includes('..')&&email.split('@')[0].length<=64&&!email.startsWith('.')&&!email.split('@')[0].endsWith('.');
