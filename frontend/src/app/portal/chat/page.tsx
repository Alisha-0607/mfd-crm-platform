"use client";

import React from "react";
import { ChatPanel } from "@/components/chat/ChatPanel";

export default function PortalChatPage() {
  return (
    <div className="py-2">
      <ChatPanel
        mode="client"
        title="AI Advisory Assistant"
        subtitle="Ask questions regarding your holdings, upcoming SIP deductions, or submit service requests"
      />
    </div>
  );
}
