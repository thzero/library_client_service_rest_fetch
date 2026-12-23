// import crc32 from 'crc/crc32'

import LibraryClientConstants from '@thzero/library_client/constants.js';

import LibraryCommonUtility from '@thzero/library_common/utility/index.js';
import Response from '@thzero/library_common/response/index.js';

import RestCommunicationService from '@thzero/library_client/service/restCommunication.js';

const separator = ': ';
const acceptType = 'accept';
const contentType = 'Content-Type';
const contentTypeJson = 'application/json';
const defaultTimeout = 30000;

class FetchRestCommunicationService extends RestCommunicationService {
	constructor() {
		super();

		this._refreshing = null;
		this._serviceAuth = null;
	}

	async init(injector) {
		await super.init(injector);

		this._serviceAuth = this._injector.getService(LibraryClientConstants.InjectorKeys.SERVICE_AUTH);
	}

	async delete(correlationId, key, url, options) {
		return await this._request(correlationId, key, options, (executor) => executor.delete(LibraryCommonUtility.formatUrl(url), {}));
	}

	async deleteById(correlationId, key, url, id, options) {
		options = options ? options : {};
		options.ignoreContentType = true;		
		return await this._request(correlationId, key, options, (executor) => executor.delete(LibraryCommonUtility.formatUrlParams(url, id), {}));
	}

	async get(correlationId, key, url, options) {
		return await this._request(correlationId, key, options, (executor) => executor.get(LibraryCommonUtility.formatUrl(url)));
	}

	async getById(correlationId, key, url, id, options) {
		return await this._request(correlationId, key, options, (executor) => executor.get(LibraryCommonUtility.formatUrlParams(url, id)));
	}

	async post(correlationId, key, url, body, options) {
		return await this._request(correlationId, key, options, (executor) => executor.post(LibraryCommonUtility.formatUrl(url), body));
	}

	async postById(correlationId, key, url, id, body, options) {
		return await this._request(correlationId, key, options, (executor) => executor.post(LibraryCommonUtility.formatUrlParams(url, id), body));
	}

	async _create(correlationId, key, opts) {
		const config = this._config.getBackend(correlationId, key);
		let baseUrl = config.baseUrl;
		if (!baseUrl.endsWith('/'))
			baseUrl += '/';

		if (opts && opts.replacements)
			baseUrl = baseUrl.replace(/\{([^\}]+)?}/g, ($1, $2) => {
				const value = opts.replacements[$2];
				if (value === null || value === undefined)
					throw new Error(`Missing replacement '${$2}' for backend '${key}'.`);
				return encodeURIComponent(value);
			});

		const token = await this._addTokenHeader();
		const headers = {};
		if (config.apiKey)
			headers[LibraryClientConstants.Headers.AuthKeys.API] = config.apiKey;
		if (!(opts && opts.ignoreCorrelationId))
			headers[LibraryClientConstants.Headers.CorrelationId] = correlationId ? correlationId : LibraryCommonUtility.generateId();
		if (token && !(opts && opts.ignoreToken))
			headers[LibraryClientConstants.Headers.AuthKeys.AUTH] = LibraryClientConstants.Headers.AuthKeys.AUTH_BEARER + separator + token;

		const ignoreAcceptType = !!(opts && opts.ignoreAcceptType);
		if (!ignoreAcceptType)
			headers[acceptType] = (opts?.acceptType ?? contentTypeJson);

		const ignoreContentType = !!(opts && opts.ignoreContentType);
		if (!ignoreContentType)
			headers[contentType] = (opts?.contentType ?? contentTypeJson);

		// a caller's headers win over the defaults; this built the merged map into opts,
		// where it was never sent
		if (opts && opts.headers)
			Object.assign(headers, opts.headers);

		const timeout = config.timeout ? config.timeout : defaultTimeout;
		const redirect = headers[LibraryClientConstants.Headers.AuthKeys.API] ? 'error' : 'follow';
		const request = (method, url, body) => fetch(baseUrl + url, {
			body,
			headers,
			method,
			redirect,
			signal: AbortSignal.timeout(timeout)
		});

		const instance = {
			token,
			delete: async (url, body) => {
				return await request('DELETE', url, JSON.stringify(body ?? {}));
			},
			get: async (url) => {
				return await request('GET', url);
			},
			post: async (url, body) => {
				return await request('POST', url, JSON.stringify(body));
			}
		};

		return instance;
	}

	async _refreshShared(correlationId) {
		if (!this._refreshing) {
			this._refreshing = Promise.resolve()
				.then(() => this._requestNewToken(correlationId, true))
				.catch((err) => this._logger.exception('FetchRestCommunicationService', '_refreshShared', err, correlationId))
				.finally(() => { this._refreshing = null; });
		}
		await this._refreshing;
	}

	async _request(correlationId, key, options, call) {
		const executor = await this._create(correlationId, key, options);
		let response = await call(executor);

		if ((response.status === 401) && !options?.noRemoteLog) {
			let token = await this._addTokenHeader();
			if (token === executor.token) {
				await this._refreshShared(correlationId);
				token = await this._addTokenHeader();
			}
			if (token && (token !== executor.token) && !options?.ignoreToken)
				response = await call(await this._create(correlationId, key, options));
		}

		return await this._validate(correlationId, response, options);
	}

	_requestNewToken(correlationId, force) {
		// was refreshToken(null, true): the arguments shifted, so the auth service
		// saw no correlationId, the user as true, and no forced refresh
		return this._refreshToken(correlationId, force);
	}

	async _validate(correlationId, response, options) {
		if (response.status === 200) {
			// TODO: CRC
			// if (response.data.results && response.data.results.data) {
			// 	const dataCheck = crc32(JSON.stringify(response.data.results)).toString(16)
			// 	if (!response.data.check != dataCheck)
			// 		return this._error('FetchRestCommunicationService', '_validate')
			// }
			return await response.json();
		}

		// The server's message and code say why it refused. Provide error upstream.
		const body = (typeof response.json === 'function') ? await response.json().catch(() => null) : null;
		const message = body?.message ?? `Request failed (${response.status}).`;

		// The remote logger's own requests: logging their failure would post to the
		// logger again, and fail again, without end.
		if (options?.noRemoteLog)
			return Response.error('FetchRestCommunicationService', '_validate', message, null, null, null, correlationId);

		// Only the message: a code would add an entry to the response's errors, which forms
		// show (handleError), and apps never showed anything there for a refusal.
		return this._error('FetchRestCommunicationService', '_validate', message, null, null, null, correlationId);
	}
}

export default FetchRestCommunicationService;
