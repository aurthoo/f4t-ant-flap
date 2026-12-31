window.Free4Talk = function Free4Talk() {
    if (!window.parent) {
        throw new Error('Not found parent window');
    }

    const isDEV =
        window.location.href.indexOf("http://localhost:3456/") === 0 ||
        window.location.href.indexOf("http://localhost:6969/") === 0;

    const PARENT_ORIGIN = isDEV
        ? 'http://localhost:6969'
        : 'https://www.free4talk.com';

    const COMMAND = {
        ME: 'ME',
        PARTICIPANT_LIST: 'PARTICIPANT_LIST',
        DISPLAY_MODE: 'DISPLAY_MODE',
        READY: 'READY',
        MESSAGE: 'MESSAGE',
    };

    const PROTOCOL = {
        TCP: 'TCP',
        UDP: 'UDP',
    };

    const postMessage = (data = {}) => {
        window.parent.postMessage(data, PARENT_ORIGIN);
    };

    const sendReady = () => {
        postMessage({
            cmd: COMMAND.READY,
        });
    };

    const sendMessage = (to, data, { protocol = PROTOCOL.TCP } = {}) => {
        postMessage({
            cmd: COMMAND.MESSAGE,
            protocol,
            to: Array.isArray(to) ? to.join('|') : to,
            data,
        });
    };

    const sendTcpMessage = (to, data) => {
        return sendMessage(to, data, { protocol: PROTOCOL.TCP });
    };

    const sendUdpMessage = (to, data) => {
        return sendMessage(to, data, { protocol: PROTOCOL.UDP });
    };

    const handleMessage = event => {
        if (event.source !== window.parent) return;
        if (event.origin !== PARENT_ORIGIN) return;

        const message = event.data;

        if (!message || typeof message !== 'object') {
            return;
        }

        const { from, data: msgData } = message;

        switch (message.cmd) {
            case COMMAND.ME: {
                window.dispatchEvent(
                    new window.CustomEvent(`free4talk:me`, {
                        detail: { from, data: msgData },
                    })
                );
                break;
            }
            case COMMAND.PARTICIPANT_LIST: {
                window.dispatchEvent(
                    new window.CustomEvent(`free4talk:participant-list`, {
                        detail: { from, data: msgData },
                    })
                );
                break;
            }
            case COMMAND.DISPLAY_MODE: {
                window.dispatchEvent(
                    new window.CustomEvent(`free4talk:display-mode`, {
                        detail: { from, data: msgData },
                    })
                );
                break;
            }
            case COMMAND.READY: {
                window.dispatchEvent(
                    new window.CustomEvent(`free4talk:ready`, {
                        detail: { from, data: msgData },
                    })
                );
                break;
            }
            case COMMAND.MESSAGE: {
                window.dispatchEvent(
                    new window.CustomEvent(`free4talk:message`, {
                        detail: { from, data: msgData },
                    })
                );
                break;
            }
            default: {
                break;
            }
        }
    };

    window.addEventListener('message', handleMessage);

    const renderName = function (participantId, options) {
        const iframe = document.createElement('iframe');
        iframe.src = `/free4talk?name=${participantId}`;
        iframe.style.border = 'none';
        iframe.style.padding = '8px';
        iframe.style.fontSize = options.fontSize;
        iframe.style.color = options.color;
        iframe.style.background = 'rgba(0, 0, 0, 0.5)';
        iframe.style.borderRadius = '4px';
        iframe.style.minWidth = '120px';
        iframe.style.wordBreak = 'break-all';
        iframe.title = `Participant: ${participantId}`;
        return iframe;
    };

    const renderAvatar = function (participantId, options) {
        const avatarUrl = `/avatar/${participantId}.png`;
        const iframe = document.createElement('iframe');
        iframe.src = avatarUrl;
        iframe.style.border = 'none';
        iframe.style.width = options.width;
        iframe.style.height = options.height;
        iframe.style.background = '#fff';
        iframe.style.borderRadius = '50%';
        iframe.style.boxShadow = '0 2px 4px rgba(0, 0, 0, 0.2)';
        iframe.title = `Avatar: ${participantId}`;
        return iframe;
    };

    return {
        sendReady,
        sendMessage,
        sendTcpMessage,
        sendUdpMessage,
        renderName,
        renderAvatar,
    };
};