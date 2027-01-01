"""Local provider check: Brevo sends a single non-OTP test to the verified sender."""
import sys
from email_verification import email_provider, brevo_settings, brevo_send, open_smtp, close_smtp

def main():
    try:
        if email_provider() == "brevo":
            _, sender = brevo_settings()
            brevo_send(sender, "Creator Innovia delivery test", "Brevo accepted a test email from Creator Innovia. No registration or OTP was created.")
            print("Brevo accepted the test email. Check the sender inbox/spam and Brevo transactional logs.")
        else:
            server = open_smtp()
            close_smtp(server)
            print("SMTP authenticated successfully. Request a real registration OTP to test delivery.")
    except Exception as error:
        print("Email provider check failed:", type(error).__name__, file=sys.stderr)
        if hasattr(error, "smtp_code"):
            print("SMTP error code:", error.smtp_code, file=sys.stderr)
        sys.exit(1)

if __name__ == "__main__":
    main()
