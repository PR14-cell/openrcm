import { getApiBaseUrl } from '../config/env';

interface EmailTemplate {
  subject: string;
  message: string;
}

class EmailService {
  private getApiUrl(): string {
    const base = getApiBaseUrl();
    if (base.startsWith('http')) {
      return `${base.replace(/\/api\/v1$/, '')}/api/v1/email`;
    }
    return '/api/v1/email';
  }

  async sendSequenceEmail(to: string, template: EmailTemplate, placeholders: Record<string, string>) {
    try {
      const response = await fetch(`${this.getApiUrl()}/send`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          to_email: to,
          subject: template.subject,
          html_content: template.message,
          placeholders
        }),
      });

      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to send email');
      }

      return await response.json();
    } catch (error) {
      console.error('Error sending email:', error);
      throw error instanceof Error ? error : new Error('Failed to send email');
    }
  }

  async sendTestEmail(to: string, subject: string, message: string) {
    try {
      const response = await fetch(`${this.getApiUrl()}/send`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          to_email: to,
          subject,
          html_content: message,
          placeholders: {}
        }),
      });

      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to send email');
      }

      return await response.json();
    } catch (error) {
      console.error('Error sending test email:', error);
      throw error instanceof Error ? error : new Error('Failed to send email');
    }
  }

  async verifyConnection() {
    try {
      const response = await fetch(`${this.getApiUrl()}/test`, {
        method: 'POST',
        credentials: 'include',
      });

      if (!response.ok) {
        return false;
      }

      const data = await response.json();
      return data.success;
    } catch (error) {
      console.error('Error verifying email connection:', error);
      return false;
    }
  }

  async getConfig() {
    try {
      const response = await fetch(`${this.getApiUrl()}/config`, {
        credentials: 'include',
      });
      
      if (!response.ok) {
        throw new Error('Failed to get email configuration');
      }

      return await response.json();
    } catch (error) {
      console.error('Error getting email configuration:', error);
      throw new Error('Failed to get email configuration');
    }
  }
}

// Create and export a singleton instance
const emailService = new EmailService();
export { emailService };