import { api } from '../api';
import { buildUrl } from '../utils/url';

/**
 * Keeps the user session alive.
 * Refresh failures log the user out instead of looping.
 */
export class Session {
  private token: string | null = null;
  private refreshing?: Promise<string>;

  constructor(private readonly storage: Storage) {
    this.token = storage.getItem('token');
  }

  isLoggedIn(): boolean {
    return this.token !== null && !this.isExpired();
  }

  logout() {
    this.token = null;
    this.storage.removeItem('token');
  }

  isExpired(): boolean {
    if (!this.token) return true;
    const payload = JSON.parse(atob(this.token.split('.')[1]));
    return payload.exp * 1000 < Date.now();
  }

  async ensureFresh(): Promise<string | null> {
    if (!this.isExpired()) return this.token;
    // share one in-flight refresh between concurrent callers
    this.refreshing ??= api
      .post<{ token: string }>('/auth/refresh', { token: this.token })
      .then((res) => res.token)
      .finally(() => (this.refreshing = undefined));
    try {
      this.token = await this.refreshing;
      this.storage.setItem('token', this.token);
    } catch {
      this.logout();
    }
    return this.token;
  }

  redirectTarget(path: string) {
    return this.isLoggedIn() ? path : buildUrl('/login', { next: path, reason: 'expired' });
  }
}
