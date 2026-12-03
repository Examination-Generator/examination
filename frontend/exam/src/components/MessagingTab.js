import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import * as messagingService from '../services/messagingService';
import AlertModal from './AlertModal';
import ConfirmModal from './ConfirmModal';

/**
 * Unified Messaging module.
 * One inbox that merges SMS conversations and in-app support messages.
 * Left: searchable, filterable list (All / Unread / SMS / Support) + "New SMS".
 * Right: the open thread (or the new-SMS composer) with a channel-aware reply box.
 */

const CHANNEL = {
    sms: {
        label: 'SMS',
        badge: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
        avatar: 'from-emerald-400 to-emerald-600',
        bubble: 'bg-emerald-600 text-white',
        accent: 'focus:ring-emerald-500',
        button: 'bg-emerald-600 hover:bg-emerald-700',
        quote: 'border-emerald-500 bg-emerald-50'
    },
    support: {
        label: 'Support',
        badge: 'bg-violet-50 text-violet-700 ring-violet-200',
        avatar: 'from-violet-400 to-violet-600',
        bubble: 'bg-violet-600 text-white',
        accent: 'focus:ring-violet-500',
        button: 'bg-violet-600 hover:bg-violet-700',
        quote: 'border-violet-500 bg-violet-50'
    }
};

const Icon = ({ d, className = 'w-5 h-5' }) => (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={d} />
    </svg>
);

const ICONS = {
    send: 'M12 19l9 2-9-18-9 18 9-2zm0 0v-8',
    back: 'M15 19l-7-7 7-7',
    close: 'M6 18L18 6M6 6l12 12',
    search: 'M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z',
    refresh: 'M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15',
    trash: 'M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16',
    clip: 'M15.172 7l-6.586 6.586a2 2 0 102.828 2.828L18 9.828a4 4 0 00-5.657-5.657L5.757 10.757a6 6 0 108.486 8.486L20 13',
    plus: 'M12 4v16m8-8H4',
    chat: 'M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z',
    phone: 'M12 18h.01M8 21h8a2 2 0 002-2V5a2 2 0 00-2-2H8a2 2 0 00-2 2v14a2 2 0 002 2z',
    mail: 'M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z',
    file: 'M7 21h10a2 2 0 002-2V7l-5-5H7a2 2 0 00-2 2v15a2 2 0 002 2zM14 2v5h5M10 13h4M10 17h4'
};

const initial = (s) => ((s || '?').trim()[0] || '?').toUpperCase();

const formatListTime = (value) => {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    const diffH = (Date.now() - date.getTime()) / 36e5;
    if (diffH < 24 && date.getDate() === new Date().getDate()) {
        return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
    if (diffH < 168) return date.toLocaleDateString([], { weekday: 'short' });
    return date.toLocaleDateString([], { day: 'numeric', month: 'short' });
};

const formatFull = (value) => {
    if (!value) return '';
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

const dayLabel = (value) => {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '';
    const today = new Date();
    const y = new Date(); y.setDate(today.getDate() - 1);
    if (d.toDateString() === today.toDateString()) return 'Today';
    if (d.toDateString() === y.toDateString()) return 'Yesterday';
    return d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
};

const ReadTicks = ({ seen }) => (
    <span className={`inline-flex items-center ${seen ? 'text-sky-300' : 'text-white/60'}`} title={seen ? 'Seen by user' : 'Sent'}>
        <Icon d="M5 13l4 4L19 7" className="w-3 h-3" />
        <Icon d="M5 13l4 4L19 7" className="w-3 h-3 -ml-1.5" />
    </span>
);

const Avatar = ({ name, channel, size = 'w-11 h-11', text = 'text-sm' }) => (
    <div className={`${size} rounded-full bg-gradient-to-br ${CHANNEL[channel].avatar} flex items-center justify-center flex-shrink-0 shadow-sm`}>
        <span className={`text-white font-semibold ${text}`}>{initial(name)}</span>
    </div>
);

const Spinner = ({ className = 'h-8 w-8 border-gray-400' }) => (
    <div className={`animate-spin rounded-full border-b-2 ${className}`} />
);

export default function MessagingTab() {
    // ---- list data ----
    const [smsConversations, setSmsConversations] = useState([]);
    const [supportMessages, setSupportMessages] = useState([]);
    const [supportUnread, setSupportUnread] = useState(0);
    const [isLoading, setIsLoading] = useState(true);

    // ---- list controls ----
    const [filter, setFilter] = useState('all'); // all | unread | sms | support
    const [listSearch, setListSearch] = useState('');

    // ---- selection ----
    // active = null | { mode: 'new' } | { channel: 'sms', key: phone } | { channel: 'support', key: id }
    const [active, setActive] = useState(null);
    const [smsThread, setSmsThread] = useState([]);
    const [supportThread, setSupportThread] = useState(null);
    const [isThreadLoading, setIsThreadLoading] = useState(false);

    // ---- composer ----
    const [text, setText] = useState('');
    const [quotedText, setQuotedText] = useState('');
    const [attachmentFile, setAttachmentFile] = useState(null);
    const [isSending, setIsSending] = useState(false);

    // ---- new SMS ----
    const [contactQuery, setContactQuery] = useState('');
    const [contactResults, setContactResults] = useState([]);
    const [selectedContacts, setSelectedContacts] = useState([]);
    const [isSearching, setIsSearching] = useState(false);

    // ---- dialogs ----
    const [alertState, setAlertState] = useState({ open: false, title: '', message: '', type: 'info' });
    const [confirmState, setConfirmState] = useState({ open: false, title: '', message: '', onConfirm: null });

    const endRef = useRef(null);
    const fileRef = useRef(null);
    const searchTimer = useRef(null);
    const activeRef = useRef(active);
    activeRef.current = active;

    const showAlert = (title, message, type = 'error') => setAlertState({ open: true, title, message, type });

    // ================= loading =================
    const loadSms = useCallback(async () => {
        try {
            const data = await messagingService.getAllSMSConversations();
            setSmsConversations(Array.isArray(data) ? data : []);
        } catch (e) { /* keep previous list */ }
    }, []);

    const loadSupport = useCallback(async () => {
        try {
            let data = await messagingService.getSystemMessages({});
            if (!data || data.length === 0) {
                // Recovery path kept from the old module: unread endpoint may still have data.
                data = await messagingService.getSystemMessages({ unreadOnly: true });
            }
            setSupportMessages(Array.isArray(data) ? data : []);
        } catch (e) { /* keep previous list */ }
    }, []);

    const loadUnread = useCallback(async () => {
        try {
            setSupportUnread((await messagingService.getUnreadMessageCount()) || 0);
        } catch (e) { /* ignore */ }
    }, []);

    const loadSmsThread = useCallback(async (phone, silent = false) => {
        if (!silent) setIsThreadLoading(true);
        try {
            const msgs = await messagingService.getSMSConversation(phone);
            setSmsThread(msgs || []);
        } catch (e) {
            if (!silent) setSmsThread([]);
        } finally {
            if (!silent) setIsThreadLoading(false);
        }
    }, []);

    const loadSupportThread = useCallback(async (id, silent = false) => {
        if (!silent) setIsThreadLoading(true);
        try {
            const conv = await messagingService.getSystemMessageConversation(id);
            setSupportThread(conv);
            loadSupport();
            loadUnread();
        } catch (e) { /* ignore */ } finally {
            if (!silent) setIsThreadLoading(false);
        }
    }, [loadSupport, loadUnread]);

    useEffect(() => {
        (async () => {
            await Promise.all([loadSms(), loadSupport(), loadUnread()]);
            setIsLoading(false);
        })();
    }, [loadSms, loadSupport, loadUnread]);

    // Poll: support every 5s (as before), SMS list every 15s, and the open thread.
    useEffect(() => {
        const fast = setInterval(() => {
            loadSupport();
            loadUnread();
            const a = activeRef.current;
            if (a?.channel === 'support') loadSupportThread(a.key, true);
            if (a?.channel === 'sms') loadSmsThread(a.key, true);
        }, 5000);
        const slow = setInterval(loadSms, 15000);
        return () => { clearInterval(fast); clearInterval(slow); };
    }, [loadSupport, loadUnread, loadSms, loadSupportThread, loadSmsThread]);

    useEffect(() => {
        endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [smsThread, supportThread]);

    // ================= unified list =================
    const items = useMemo(() => {
        const sms = smsConversations.map(c => ({
            channel: 'sms',
            key: c.phone_number,
            title: c.name || c.phone_number,
            subtitle: c.name ? c.phone_number : '',
            preview: c.last_message || '',
            time: c.last_message_at,
            unread: 0
        }));
        const support = supportMessages.map(m => {
            const unreadReplies = m.unread_replies_count || 0;
            return {
                channel: 'support',
                key: m.id,
                title: m.sender_name || m.sender_phone_number || 'Unknown user',
                subtitle: m.subject || 'No subject',
                preview: m.message || '',
                time: m.last_activity_at || m.created_at,
                unread: unreadReplies + (m.is_read ? 0 : 1),
                replies: m.replies_count || 0
            };
        });
        return [...sms, ...support].sort((a, b) => new Date(b.time || 0) - new Date(a.time || 0));
    }, [smsConversations, supportMessages]);

    const visibleItems = useMemo(() => {
        const q = listSearch.trim().toLowerCase();
        return items.filter(it => {
            if (filter === 'sms' && it.channel !== 'sms') return false;
            if (filter === 'support' && it.channel !== 'support') return false;
            if (filter === 'unread' && !it.unread) return false;
            if (!q) return true;
            return `${it.title} ${it.subtitle} ${it.preview}`.toLowerCase().includes(q);
        });
    }, [items, filter, listSearch]);

    const counts = useMemo(() => ({
        all: items.length,
        unread: items.filter(i => i.unread).length,
        sms: smsConversations.length,
        support: supportMessages.length
    }), [items, smsConversations, supportMessages]);

    // ================= actions =================
    const resetComposer = () => {
        setText(''); setQuotedText(''); setAttachmentFile(null);
        if (fileRef.current) fileRef.current.value = '';
    };

    const openItem = (item) => {
        resetComposer();
        setActive({ channel: item.channel, key: item.key });
        if (item.channel === 'sms') {
            setSupportThread(null);
            loadSmsThread(item.key);
        } else {
            setSmsThread([]);
            setSupportThread(null);
            loadSupportThread(item.key);
        }
    };

    const startNew = () => {
        resetComposer();
        setSelectedContacts([]); setContactQuery(''); setContactResults([]);
        setActive({ mode: 'new' });
    };

    const closeThread = () => {
        setActive(null); setSmsThread([]); setSupportThread(null); resetComposer();
    };

    const handleContactSearch = (q) => {
        setContactQuery(q);
        clearTimeout(searchTimer.current);
        if (q.trim().length < 2) { setContactResults([]); return; }
        searchTimer.current = setTimeout(async () => {
            setIsSearching(true);
            try {
                setContactResults((await messagingService.searchContacts(q)) || []);
            } catch (e) {
                setContactResults([]);
            } finally {
                setIsSearching(false);
            }
        }, 300);
    };

    const addContact = (c) => {
        setSelectedContacts(prev => prev.some(p => p.phone_number === c.phone_number) ? prev : [...prev, c]);
        setContactQuery(''); setContactResults([]);
    };

    const removeContact = (phone) => setSelectedContacts(prev => prev.filter(c => c.phone_number !== phone));

    const sendNewSms = async () => {
        if (!text.trim() || selectedContacts.length === 0) return;
        setIsSending(true);
        try {
            await messagingService.sendSMS({
                recipients: selectedContacts.map(c => c.phone_number),
                message: text
            });
            const first = selectedContacts[0];
            const single = selectedContacts.length === 1;
            setSelectedContacts([]); resetComposer();
            await loadSms();
            if (single) {
                setActive({ channel: 'sms', key: first.phone_number });
                loadSmsThread(first.phone_number);
            } else {
                setActive(null);
                showAlert('Sent', `Message sent to ${selectedContacts.length} recipients.`, 'success');
            }
        } catch (e) {
            showAlert('Error', 'Failed to send message. Please try again.');
        } finally {
            setIsSending(false);
        }
    };

    const sendReply = async () => {
        if (!active?.channel) return;
        if (active.channel === 'sms') {
            if (!text.trim()) return;
            setIsSending(true);
            try {
                await messagingService.sendSMS({
                    recipients: [active.key],
                    message: quotedText ? `Re: "${quotedText}"\n\n${text}` : text
                });
                resetComposer();
                await loadSmsThread(active.key, true);
                loadSms();
            } catch (e) {
                showAlert('Error', 'Failed to send reply. Please try again.');
            } finally {
                setIsSending(false);
            }
        } else {
            if (!text.trim() && !attachmentFile) return;
            setIsSending(true);
            try {
                await messagingService.replyToSystemMessage(active.key, {
                    message: text,
                    quotedText: quotedText || undefined,
                    attachment: attachmentFile || undefined
                });
                resetComposer();
                loadSupportThread(active.key, true);
            } catch (e) {
                showAlert('Error', 'Failed to send reply. Please try again.');
            } finally {
                setIsSending(false);
            }
        }
    };

    const deleteSupport = () => {
        const id = active?.key;
        setConfirmState({
            open: true,
            title: 'Delete conversation',
            message: 'Are you sure you want to delete this support conversation?',
            onConfirm: async () => {
                setConfirmState(s => ({ ...s, open: false }));
                try {
                    await messagingService.deleteSystemMessage(id);
                    closeThread();
                    await Promise.all([loadSupport(), loadUnread()]);
                } catch (e) {
                    showAlert('Error', 'Failed to delete the conversation. Please try again.');
                }
            }
        });
    };

    const captureQuote = () => {
        const selected = window.getSelection().toString().trim();
        if (selected) setQuotedText(selected);
    };

    // ================= render helpers =================
    const activeItem = useMemo(() => {
        if (!active?.channel) return null;
        return items.find(i => i.channel === active.channel && String(i.key) === String(active.key)) || null;
    }, [active, items]);

    const renderAttachment = (item, mine) => {
        if (!item?.attachment_url) return null;
        const name = item.attachment_name || 'attachment';
        const isPdf = (item.attachment_content_type || '').toLowerCase().includes('pdf') || name.toLowerCase().endsWith('.pdf');
        return (
            <a
                href={item.attachment_url}
                target="_blank"
                rel="noreferrer"
                className={`mt-2 inline-flex items-center gap-2 px-3 py-2 rounded-xl text-sm transition ${
                    mine ? 'bg-white/15 hover:bg-white/25 text-white' : 'bg-gray-100 hover:bg-gray-200 text-gray-800'
                }`}
            >
                <Icon d={isPdf ? ICONS.file : ICONS.clip} className="w-4 h-4" />
                <span className="truncate max-w-[220px]">{name}</span>
            </a>
        );
    };

    const Bubble = ({ mine, channel, name, time, children, quote, receipt, tag }) => (
        <div className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[85%] md:max-w-[70%] ${mine ? 'items-end' : 'items-start'} flex flex-col`}>
                {(tag || (!mine && name)) && (
                    <div className="flex items-center gap-2 mb-1 px-1 text-xs text-gray-500">
                        {!mine && name && <span className="font-medium text-gray-700">{name}</span>}
                        {tag && <span className="px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 font-medium">{tag}</span>}
                    </div>
                )}
                <div className={`px-4 py-2.5 shadow-sm ${
                    mine
                        ? `${CHANNEL[channel].bubble} rounded-2xl rounded-br-md`
                        : 'bg-white text-gray-900 border border-gray-200 rounded-2xl rounded-bl-md'
                }`}>
                    {quote && (
                        <div className={`mb-2 pl-3 border-l-2 text-xs italic ${mine ? 'border-white/60 text-white/80' : 'border-gray-300 text-gray-500'}`}>
                            “{quote}”
                        </div>
                    )}
                    {children}
                </div>
                <div className="flex items-center gap-1.5 mt-1 px-1 text-[11px] text-gray-400">
                    <span>{formatFull(time)}</span>
                    {receipt}
                </div>
            </div>
        </div>
    );

    const withDayDividers = (messages, getTime, render) => {
        let last = '';
        return messages.map((m, i) => {
            const label = dayLabel(getTime(m));
            const showDivider = label && label !== last;
            last = label || last;
            return (
                <div key={i} className="space-y-3">
                    {showDivider && (
                        <div className="flex justify-center">
                            <span className="text-[11px] font-medium text-gray-500 bg-white/80 border border-gray-200 rounded-full px-3 py-1">{label}</span>
                        </div>
                    )}
                    {render(m, i)}
                </div>
            );
        });
    };

    // ================= panes =================
    const listPane = (
        <aside className={`${active ? 'hidden md:flex' : 'flex'} md:w-[340px] lg:w-[380px] w-full flex-shrink-0 flex-col border-r border-gray-200 bg-white`}>
            <div className="p-4 pb-3 space-y-3">
                <div className="flex items-center justify-between">
                    <div>
                        <h2 className="text-xl font-bold text-gray-900">Messages</h2>
                        <p className="text-xs text-gray-500">SMS and support in one place</p>
                    </div>
                    <div className="flex items-center gap-1">
                        <button
                            onClick={() => { loadSms(); loadSupport(); loadUnread(); }}
                            className="p-2 rounded-full text-gray-500 hover:bg-gray-100 transition"
                            title="Refresh"
                        >
                            <Icon d={ICONS.refresh} />
                        </button>
                        <button
                            onClick={startNew}
                            className="inline-flex items-center gap-1.5 bg-gray-900 hover:bg-black text-white text-sm font-semibold px-3.5 py-2 rounded-full shadow-sm transition"
                        >
                            <Icon d={ICONS.plus} className="w-4 h-4" />
                            New SMS
                        </button>
                    </div>
                </div>

                <div className="relative">
                    <Icon d={ICONS.search} className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
                    <input
                        value={listSearch}
                        onChange={(e) => setListSearch(e.target.value)}
                        placeholder="Search conversations"
                        className="w-full pl-10 pr-3 py-2.5 bg-gray-100 rounded-xl text-sm border border-transparent focus:bg-white focus:border-gray-300 focus:outline-none"
                    />
                </div>

                <div className="flex gap-1.5 overflow-x-auto pb-1">
                    {[
                        ['all', 'All', counts.all],
                        ['unread', 'Unread', counts.unread],
                        ['sms', 'SMS', counts.sms],
                        ['support', 'Support', counts.support]
                    ].map(([id, label, n]) => (
                        <button
                            key={id}
                            onClick={() => setFilter(id)}
                            className={`whitespace-nowrap px-3 py-1.5 rounded-full text-xs font-semibold transition ${
                                filter === id ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                            }`}
                        >
                            {label}
                            <span className={`ml-1.5 ${filter === id ? 'text-white/70' : 'text-gray-400'}`}>
                                {id === 'unread' && supportUnread > n ? supportUnread : n}
                            </span>
                        </button>
                    ))}
                </div>
            </div>

            <div className="flex-1 overflow-y-auto border-t border-gray-100">
                {isLoading ? (
                    <div className="flex justify-center py-16"><Spinner /></div>
                ) : visibleItems.length === 0 ? (
                    <div className="px-8 py-16 text-center text-gray-500">
                        <Icon d={ICONS.chat} className="w-12 h-12 mx-auto mb-3 text-gray-300" />
                        <p className="font-semibold text-gray-700">Nothing here</p>
                        <p className="text-sm mt-1">
                            {listSearch || filter !== 'all' ? 'Try another filter or search.' : 'Start a conversation with New SMS.'}
                        </p>
                    </div>
                ) : (
                    visibleItems.map(item => {
                        const selected = active?.channel === item.channel && String(active.key) === String(item.key);
                        return (
                            <button
                                key={`${item.channel}-${item.key}`}
                                onClick={() => openItem(item)}
                                className={`w-full text-left px-4 py-3 flex gap-3 transition border-l-4 ${
                                    selected ? 'bg-gray-100 border-gray-900' : 'border-transparent hover:bg-gray-50'
                                }`}
                            >
                                <div className="relative">
                                    <Avatar name={item.title} channel={item.channel} />
                                    <span className={`absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full ring-2 ring-white flex items-center justify-center text-white ${
                                        item.channel === 'sms' ? 'bg-emerald-600' : 'bg-violet-600'
                                    }`}>
                                        <Icon d={item.channel === 'sms' ? ICONS.phone : ICONS.mail} className="w-3 h-3" />
                                    </span>
                                </div>
                                <div className="flex-1 min-w-0">
                                    <div className="flex items-baseline justify-between gap-2">
                                        <p className={`truncate text-sm ${item.unread ? 'font-bold text-gray-900' : 'font-semibold text-gray-800'}`}>
                                            {item.title}
                                        </p>
                                        <span className={`text-[11px] flex-shrink-0 ${item.unread ? 'text-blue-600 font-semibold' : 'text-gray-400'}`}>
                                            {formatListTime(item.time)}
                                        </span>
                                    </div>
                                    {item.channel === 'support' && (
                                        <p className={`truncate text-xs ${item.unread ? 'text-gray-900 font-semibold' : 'text-gray-600'}`}>{item.subtitle}</p>
                                    )}
                                    <div className="flex items-center justify-between gap-2">
                                        <p className="truncate text-xs text-gray-500">{item.preview}</p>
                                        {item.unread > 0 && (
                                            <span className="flex-shrink-0 min-w-5 h-5 px-1.5 rounded-full bg-blue-600 text-white text-[10px] font-bold flex items-center justify-center">
                                                {item.unread > 99 ? '99+' : item.unread}
                                            </span>
                                        )}
                                    </div>
                                </div>
                            </button>
                        );
                    })
                )}
            </div>
        </aside>
    );

    const emptyPane = (
        <div className="flex-1 hidden md:flex items-center justify-center bg-gray-50">
            <div className="text-center max-w-xs">
                <div className="w-20 h-20 mx-auto mb-4 rounded-3xl bg-white shadow-sm border border-gray-200 flex items-center justify-center text-gray-400">
                    <Icon d={ICONS.chat} className="w-9 h-9" />
                </div>
                <p className="font-bold text-gray-800 text-lg">Select a conversation</p>
                <p className="text-sm text-gray-500 mt-1">Pick an SMS or support thread from the list, or start a new SMS.</p>
                <button onClick={startNew} className="mt-4 inline-flex items-center gap-2 bg-gray-900 text-white text-sm font-semibold px-4 py-2 rounded-full hover:bg-black transition">
                    <Icon d={ICONS.plus} className="w-4 h-4" /> New SMS
                </button>
            </div>
        </div>
    );

    const newSmsPane = (
        <section className="flex-1 flex flex-col min-w-0 bg-gray-50">
            <header className="bg-white border-b border-gray-200 px-4 py-3 flex items-center gap-3">
                <button onClick={closeThread} className="md:hidden p-2 -ml-2 rounded-full hover:bg-gray-100"><Icon d={ICONS.back} /></button>
                <div className="w-10 h-10 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center"><Icon d={ICONS.send} /></div>
                <div className="flex-1">
                    <h3 className="font-bold text-gray-900 leading-tight">New SMS</h3>
                    <p className="text-xs text-gray-500">Sent from “Speedstar Exam” to one or many users</p>
                </div>
                <button onClick={closeThread} className="hidden md:block p-2 rounded-full hover:bg-gray-100 text-gray-500"><Icon d={ICONS.close} /></button>
            </header>

            <div className="flex-1 overflow-y-auto p-4 md:p-6">
                <div className="max-w-2xl mx-auto bg-white rounded-2xl border border-gray-200 shadow-sm p-5 space-y-5">
                    <div>
                        <label className="block text-sm font-semibold text-gray-700 mb-2">To</label>
                        <div className="flex flex-wrap gap-2 mb-2">
                            {selectedContacts.map(c => (
                                <span key={c.phone_number} className="inline-flex items-center gap-2 bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200 pl-3 pr-1.5 py-1 rounded-full text-sm">
                                    <span className="font-medium">{c.name}</span>
                                    <span className="text-xs text-emerald-600">{c.phone_number}</span>
                                    <button onClick={() => removeContact(c.phone_number)} className="p-1 rounded-full hover:bg-emerald-100">
                                        <Icon d={ICONS.close} className="w-3 h-3" />
                                    </button>
                                </span>
                            ))}
                        </div>
                        <div className="relative">
                            <Icon d={ICONS.search} className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
                            <input
                                value={contactQuery}
                                onChange={(e) => handleContactSearch(e.target.value)}
                                placeholder="Search by name or phone number"
                                className="w-full pl-10 pr-10 py-3 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent"
                            />
                            {isSearching && <div className="absolute right-3 top-1/2 -translate-y-1/2"><Spinner className="h-5 w-5 border-emerald-600" /></div>}
                        </div>
                        {contactResults.length > 0 && (
                            <div className="mt-2 border border-gray-200 rounded-xl max-h-52 overflow-y-auto shadow-sm">
                                {contactResults.map(c => (
                                    <button key={c.phone_number} onClick={() => addContact(c)} className="w-full text-left px-4 py-2.5 hover:bg-gray-50 border-b border-gray-100 last:border-b-0 flex items-center gap-3">
                                        <Avatar name={c.name} channel="sms" size="w-8 h-8" text="text-xs" />
                                        <div>
                                            <p className="text-sm font-semibold text-gray-900">{c.name}</p>
                                            <p className="text-xs text-gray-500">{c.phone_number}</p>
                                        </div>
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>

                    <div>
                        <label className="block text-sm font-semibold text-gray-700 mb-2">Message</label>
                        <textarea
                            value={text}
                            onChange={(e) => setText(e.target.value)}
                            rows={7}
                            placeholder="Type your message…"
                            className="w-full px-4 py-3 border border-gray-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent resize-none"
                        />
                        <div className="mt-1.5 flex justify-between text-xs text-gray-500">
                            <span>{text.length} characters · {Math.max(1, Math.ceil(text.length / 160))} SMS</span>
                            <span>{selectedContacts.length} recipient{selectedContacts.length === 1 ? '' : 's'}</span>
                        </div>
                    </div>

                    <button
                        onClick={sendNewSms}
                        disabled={isSending || !text.trim() || selectedContacts.length === 0}
                        className="w-full bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-300 text-white py-3 rounded-xl font-semibold transition flex items-center justify-center gap-2"
                    >
                        {isSending ? <><Spinner className="h-5 w-5 border-white" /> Sending…</> : <><Icon d={ICONS.send} /> Send SMS</>}
                    </button>
                </div>
            </div>
        </section>
    );

    const threadPane = () => {
        const channel = active.channel;
        const isSms = channel === 'sms';
        const title = activeItem?.title
            || (isSms ? active.key : (supportThread?.sender_name || supportThread?.sender_phone_number || 'Support message'));
        const sub = isSms
            ? (activeItem?.subtitle || '')
            : (supportThread?.subject || activeItem?.subtitle || 'No subject');
        const canSend = isSms ? !!text.trim() : (!!text.trim() || !!attachmentFile);

        return (
            <section className="flex-1 flex flex-col min-w-0 bg-gray-50">
                <header className="bg-white border-b border-gray-200 px-4 py-3 flex items-center gap-3">
                    <button onClick={closeThread} className="md:hidden p-2 -ml-2 rounded-full hover:bg-gray-100"><Icon d={ICONS.back} /></button>
                    <Avatar name={title} channel={channel} />
                    <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                            <h3 className="font-bold text-gray-900 truncate leading-tight">{title}</h3>
                            <span className={`text-[10px] uppercase tracking-wide font-bold px-2 py-0.5 rounded-full ring-1 ${CHANNEL[channel].badge}`}>
                                {CHANNEL[channel].label}
                            </span>
                        </div>
                        <p className="text-xs text-gray-500 truncate">{sub || (isSms ? active.key : '')}</p>
                    </div>
                    {!isSms && (
                        <button onClick={deleteSupport} className="p-2 rounded-full text-gray-500 hover:bg-red-50 hover:text-red-600 transition" title="Delete conversation">
                            <Icon d={ICONS.trash} />
                        </button>
                    )}
                    <button onClick={closeThread} className="hidden md:block p-2 rounded-full hover:bg-gray-100 text-gray-500" title="Close">
                        <Icon d={ICONS.close} />
                    </button>
                </header>

                <div className="flex-1 overflow-y-auto px-4 md:px-6 py-5 space-y-3" onMouseUp={captureQuote}>
                    {isThreadLoading || (!isSms && !supportThread) ? (
                        <div className="flex justify-center py-16"><Spinner /></div>
                    ) : isSms ? (
                        smsThread.length === 0 ? (
                            <p className="text-center text-sm text-gray-500 py-16">No messages yet</p>
                        ) : (
                            withDayDividers(smsThread, m => m.sent_at, (m) => (
                                <Bubble
                                    mine={m.direction === 'outgoing'}
                                    channel="sms"
                                    name={title}
                                    time={m.sent_at}
                                >
                                    <p className="whitespace-pre-wrap text-sm leading-relaxed break-words">{m.message}</p>
                                </Bubble>
                            ))
                        )
                    ) : (
                        (() => {
                            const original = {
                                from_user: true,
                                message: supportThread.message,
                                created_at: supportThread.created_at,
                                sender_name: supportThread.sender_name,
                                attachment_url: supportThread.attachment_url,
                                attachment_name: supportThread.attachment_name,
                                attachment_content_type: supportThread.attachment_content_type,
                                original: true
                            };
                            const all = [original, ...(supportThread.replies || [])];
                            return withDayDividers(all, m => m.created_at, (m) => {
                                const mine = !!m.is_from_admin;
                                return (
                                    <Bubble
                                        mine={mine}
                                        channel="support"
                                        name={m.sender_name || (mine ? 'Editor' : 'User')}
                                        time={m.created_at}
                                        quote={m.quoted_text}
                                        tag={m.original ? 'Original message' : undefined}
                                        receipt={mine ? <ReadTicks seen={m.is_read} /> : null}
                                    >
                                        {m.original && supportThread.subject && (
                                            <p className="font-semibold text-sm mb-1">{supportThread.subject}</p>
                                        )}
                                        <p className="whitespace-pre-wrap text-sm leading-relaxed break-words">{m.message}</p>
                                        {renderAttachment(m, mine)}
                                    </Bubble>
                                );
                            });
                        })()
                    )}
                    <div ref={endRef} />
                </div>

                <footer className="bg-white border-t border-gray-200 p-3 md:p-4">
                    {quotedText && (
                        <div className={`mb-2 px-3 py-2 rounded-lg border-l-4 flex items-start gap-2 ${CHANNEL[channel].quote}`}>
                            <div className="flex-1 min-w-0">
                                <p className="text-[11px] font-semibold text-gray-600">Replying to</p>
                                <p className="text-sm text-gray-700 italic line-clamp-2">“{quotedText}”</p>
                            </div>
                            <button onClick={() => setQuotedText('')} className="p-1 rounded-full hover:bg-white/60 text-gray-500"><Icon d={ICONS.close} className="w-4 h-4" /></button>
                        </div>
                    )}
                    {attachmentFile && (
                        <div className="mb-2 inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-gray-100 text-sm text-gray-700">
                            <Icon d={ICONS.clip} className="w-4 h-4" />
                            <span className="truncate max-w-[260px]">{attachmentFile.name}</span>
                            <button
                                onClick={() => { setAttachmentFile(null); if (fileRef.current) fileRef.current.value = ''; }}
                                className="text-gray-500 hover:text-gray-800"
                                title="Remove attachment"
                            >
                                <Icon d={ICONS.close} className="w-4 h-4" />
                            </button>
                        </div>
                    )}
                    <div className="flex items-end gap-2">
                        {!isSms && (
                            <>
                                <input
                                    ref={fileRef}
                                    type="file"
                                    accept=".pdf,.doc,.docx,.txt,.rtf,.odt"
                                    className="hidden"
                                    onChange={(e) => setAttachmentFile(e.target.files?.[0] || null)}
                                />
                                <button
                                    onClick={() => fileRef.current?.click()}
                                    className="p-3 rounded-xl text-gray-500 hover:bg-gray-100 transition"
                                    title="Attach document or PDF"
                                >
                                    <Icon d={ICONS.clip} />
                                </button>
                            </>
                        )}
                        <textarea
                            value={text}
                            onChange={(e) => setText(e.target.value)}
                            rows={2}
                            placeholder={isSms ? 'Reply by SMS…' : 'Reply to support message…'}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendReply(); }
                            }}
                            className={`flex-1 px-4 py-2.5 bg-gray-100 rounded-2xl text-sm border border-transparent focus:bg-white focus:border-gray-300 focus:outline-none focus:ring-2 ${CHANNEL[channel].accent} resize-none`}
                        />
                        <button
                            onClick={sendReply}
                            disabled={isSending || !canSend}
                            className={`p-3 rounded-full text-white disabled:bg-gray-300 transition shadow-sm ${CHANNEL[channel].button}`}
                            title="Send"
                        >
                            {isSending ? <Spinner className="h-5 w-5 border-white" /> : <Icon d={ICONS.send} />}
                        </button>
                    </div>
                    <p className="mt-1.5 px-1 text-[11px] text-gray-400">
                        {isSms
                            ? `Sent as SMS from “Speedstar Exam” · ${text.length} chars`
                            : 'Delivered inside the app · the user sees it in their dashboard'}
                        {' · '}Select text in a message to quote it · Enter to send, Shift+Enter for a new line
                    </p>
                </footer>
            </section>
        );
    };

    return (
        <div className="bg-white rounded-2xl shadow-lg border border-gray-200 overflow-hidden flex h-[calc(100vh-170px)] min-h-[520px]">
            {listPane}
            {active?.mode === 'new' ? newSmsPane : active?.channel ? threadPane() : emptyPane}

            <AlertModal
                isOpen={alertState.open}
                onClose={() => setAlertState(s => ({ ...s, open: false }))}
                title={alertState.title}
                message={alertState.message}
                type={alertState.type}
            />
            <ConfirmModal
                isOpen={confirmState.open}
                onClose={() => setConfirmState(s => ({ ...s, open: false }))}
                onConfirm={confirmState.onConfirm}
                title={confirmState.title}
                message={confirmState.message}
                type="warning"
            />
        </div>
    );
}
