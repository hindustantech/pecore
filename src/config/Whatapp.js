// services/whatsappService.js
import axios from "axios";
import dotenv from "dotenv";

dotenv.config();

const WHATSAPP_API_KEY = process.env.WHATSAPP_API_KEY;
const WHATSAPP_SEND = process.env.WHATSAPP_SEND_OTP_URL;
const WHATSAPP_TEMPLATE_NAME = process.env.WHATSAPP_TEMPLATE_NAME || "otp";
const WHATSAPP_VERIFY = process.env.WHATSAPP_VERIFY_OTP_URL;

// Generate 4-digit OTP (1000-9999)
export function generateRandomOtp() {
    return Math.floor(1000 + Math.random() * 9000).toString();
}

// Extract UID from provider response
export function extractUid(responseData) {
    if (!responseData) return null;
    if (typeof responseData === "string") return responseData;
    return (
        responseData?.data?.uid ||
        responseData?.uid ||
        responseData?.id ||
        responseData?.Data?.Uid ||
        responseData?.data?.data?.uid ||
        null
    );
}

// Send OTP via WhatsApp (sessionId required)
export async function sendWhatsAppOtp(mobile, otp) {
    const number = mobile;
    try {
        console.log("Sending OTP to:", number);
        console.log("Sending OTP to:", otp);

        // Only include header if media ID is set
        const header = process.env.WHATSAPP_MEDIA_ID 
            ? { 
                type: "image", 
                id: process.env.WHATSAPP_MEDIA_ID 
            } 
            : undefined;

        const body = {
            sessionId: process.env.WHATSAPP_SESSION_ID, // REQUIRED
            to: number,
            templateName: process.env.WHATSAPP_TEMPLATE_NAME || "otp",
            languageCode: process.env.WHATSAPP_LANGUAGE_CODE || "en",
            templateParams: [otp],
            templateBodyText: "*{{1}}* is your verification code. For your security, do not share this code.",
            ...(process.env.WHATSAPP_MEDIA_ID && {
                header: {
                    type: "image",
                    id: process.env.WHATSAPP_MEDIA_ID
                }
            }),
            ...(process.env.WHATSAPP_MEDIA_ID && {
                components: [otp]
            })
        };

        const url = WHATSAPP_SEND;

        const resp = await axios.post(url, body, {
            headers: {
                "Content-Type": "application/json",
                "X-API-Key": WHATSAPP_API_KEY
            },
            timeout: 30000,
        });

        console.log("WhatsApp OTP Send Response:", resp.data);

        const responseData = resp.data;
        return {
            success: true,
            data: responseData,
            uid: extractUid(responseData),
        };
    } catch (err) {
        console.error("WhatsApp OTP Send Error:", err?.response?.data || err.message);
        return {
            success: false,
            error: err?.response?.data || err.message,
            data: null,
            uid: null,
        };
    }
}

// Verify OTP
export async function verifyWhatsAppOtp(uid, otp) {
    try {
        const url = `${WHATSAPP_VERIFY}?apikey=${WHATSAPP_API_KEY}&uid=${uid}&otp=${otp}`;
        
        const resp = await axios.get(url, {
            headers: { Accept: "application/json" },
            timeout: 30000,
        });
        
        const data = resp?.data || {};
        return {
            success: true,
            data,
        };
    } catch (err) {
        console.error("WhatsApp OTP Verify Error:", err?.response?.data || err.message);
        return {
            success: false,
            error: err?.response?.data || err.message,
        };
    }
}