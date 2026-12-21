const jwt = require('jsonwebtoken');
const { errorEnvelope } = require('../../packages/contracts');

/**
 * Single authoritative JWT authentication middleware.
 * Accepts both "Authorization: Bearer <token>" and raw "Authorization: <token>".
 * Fails closed if JWT_SECRET is missing.
 */
module.exports = (req, res, next) => {
    if (!process.env.JWT_SECRET) {
        return res.status(503).json(errorEnvelope({
            code: 'AUTH_CONFIG_MISSING',
            message: 'Authentication service is not properly configured.',
            requestId: req.requestId,
        }));
    }

    let token = req.header('Authorization') || req.headers.authorization;
    if (!token) {
        return res.status(401).json(errorEnvelope({
            code: 'AUTH_REQUIRED',
            message: 'Authentication required.',
            requestId: req.requestId,
        }));
    }

    if (token.startsWith('Bearer ')) {
        token = token.slice(7).trim();
    }

    if (!token) {
        return res.status(401).json(errorEnvelope({
            code: 'AUTH_REQUIRED',
            message: 'Authentication required.',
            requestId: req.requestId,
        }));
    }

    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        if (!decoded || !decoded.userId || !decoded.role) {
            return res.status(401).json(errorEnvelope({
                code: 'AUTH_INVALID',
                message: 'Invalid authentication token.',
                requestId: req.requestId,
            }));
        }
        // Normalize identity payload across all routes
        req.user = {
            userId: decoded.userId,
            role: decoded.role,
        };
        next();
    } catch {
        return res.status(401).json(errorEnvelope({
            code: 'AUTH_EXPIRED',
            message: 'Invalid or expired token.',
            requestId: req.requestId,
        }));
    }
};
