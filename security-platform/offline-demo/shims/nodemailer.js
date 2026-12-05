// Email in the demo is "sent" without leaving the phone: it shows in the message log as sent.
export default { createTransport: () => ({ sendMail: async () => ({ messageId: `demo-${Date.now()}` }), verify: async () => true }) };
