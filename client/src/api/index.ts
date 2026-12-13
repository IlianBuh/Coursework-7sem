import type { RecipeGenerationInput, RecipeGenerationResult } from './openapi.generated';
import type {
  CatalogCriteria, Category, CategoryList, ChangePasswordInput, ErrorResponse, ExternalProduct, FieldError, ProductLookup,
  LoginInput, RecipeDetail, RecipeInput, RecipeList, RecipePage, RecipeResponse, RecipeSummary,
  RecipeNoticeList, RegisterInput, User, UserResponse,
} from './openapi.generated';

export type {
  Author, CatalogCriteria, Category, ChangePasswordInput, ExternalProduct, FieldError, Ingredient, LoginInput, RecipeNoticeList,
  RecipeDetail, RecipeInput, RecipePage, RecipeSummary, RegisterInput, Step, User,
} from './openapi.generated';

export interface SessionGateway {
  getCurrentUser(signal?: AbortSignal): Promise<User>;
  signIn(input: LoginInput): Promise<User>;
  register(input: RegisterInput): Promise<User>;
  signOut(): Promise<void>;
}

export interface CatalogGateway {
  listRecipes(criteria: CatalogCriteria, signal?: AbortSignal): Promise<RecipePage>;
  listCategories(signal?: AbortSignal): Promise<Category[]>;
}

export interface RecipeDetailGateway {
  getRecipe(id: number, signal?: AbortSignal): Promise<RecipeDetail>;
}

export interface RecipeEditorGateway extends RecipeDetailGateway {
  listCategories(signal?: AbortSignal): Promise<Category[]>;
  createRecipe(input: RecipeInput, photo?: File): Promise<RecipeDetail>;
  replaceRecipe(id: number, input: RecipeInput, photo?: File): Promise<RecipeDetail>;
  deleteRecipe(id: number): Promise<void>;
}

export interface FavoriteGateway {
  save(id: number): Promise<void>;
  remove(id: number): Promise<void>;
}

export interface CabinetGateway {
  listMine(signal?: AbortSignal): Promise<RecipeSummary[]>;
  listFavorites(signal?: AbortSignal): Promise<RecipeSummary[]>;
  updateName(name: string): Promise<User>;
  changePassword(input: ChangePasswordInput): Promise<void>;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly fields: FieldError[] = [],
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

type Gateway = SessionGateway & CatalogGateway & RecipeEditorGateway & CabinetGateway & FavoriteGateway & {
  generateRecipe(input: RecipeGenerationInput, signal?: AbortSignal): Promise<RecipeInput>;
  lookupProduct(barcode: string, signal?: AbortSignal): Promise<ExternalProduct | null>;
  listNotifications(signal?: AbortSignal): Promise<RecipeNoticeList>;
  markNotificationsRead(signal?: AbortSignal): Promise<void>;
};

function recipeBody(input: RecipeInput, photo?: File): RecipeInput | FormData {
  if (!photo) return input;
  const form = new FormData();
  form.set('recipe', JSON.stringify(input));
  form.set('photo', photo);
  return form;
}

export function createApi(transport: typeof fetch = (...args) => fetch(...args)): Gateway {
  async function send<T>(path: string, method = 'GET', body?: object, signal?: AbortSignal): Promise<T> {
    let response: Response;
    try {
      const multipart = body instanceof FormData;
      response = await transport('/api/v1' + path, {
        method, signal, credentials: 'same-origin',
        headers: { Accept: 'application/json', ...(body && !multipart ? { 'Content-Type': 'application/json' } : {}) },
        body: multipart ? body : body ? JSON.stringify(body) : undefined,
      });
    } catch (error) {
      if (signal?.aborted || (error instanceof DOMException && error.name === 'AbortError')) throw error;
      throw new ApiError(0, 'NETWORK_ERROR', 'Не удалось связаться с сервером. Проверьте подключение.');
    }

    if (response.status === 204) return undefined as T;
    if (!response.ok) {
      const payload = (await response.json().catch(() => undefined)) as ErrorResponse | undefined;
      throw new ApiError(response.status, payload?.error?.code ?? 'HTTP_ERROR',
        payload?.error?.message ?? 'Сервер не смог выполнить запрос.', payload?.error?.fields);
    }
    return await response.json() as T;
  }

  return {
    getCurrentUser: async signal => (await send<UserResponse>('/auth/me', 'GET', undefined, signal)).user,
    signIn: async input => (await send<UserResponse>('/auth/login', 'POST', input)).user,
    register: async input => (await send<UserResponse>('/auth/register', 'POST', input)).user,
    signOut: async () => { await send('/auth/logout', 'POST'); },
    listRecipes: (criteria, signal) => {
      const query = new URLSearchParams();
      for (const [key, value] of Object.entries(criteria)) {
        if (value !== undefined && value !== '') query.set(key, String(value));
      }
      const search = query.size ? '?' + query.toString() : '';
      return send<RecipePage>('/recipes' + search, 'GET', undefined, signal);
    },
    listCategories: async signal => (await send<CategoryList>('/categories', 'GET', undefined, signal)).items,
    getRecipe: async (id, signal) => (await send<RecipeResponse>('/recipes/' + id, 'GET', undefined, signal)).recipe,
    createRecipe: async (input, photo) => (await send<RecipeResponse>('/recipes', 'POST', recipeBody(input, photo))).recipe,
    replaceRecipe: async (id, input, photo) => (await send<RecipeResponse>('/recipes/' + id, 'PUT', recipeBody(input, photo))).recipe,
    deleteRecipe: async id => { await send('/recipes/' + id, 'DELETE'); },
    listMine: async signal => (await send<RecipeList>('/recipes/mine', 'GET', undefined, signal)).items,
    listFavorites: async signal => (await send<RecipeList>('/favorites', 'GET', undefined, signal)).items,
    updateName: async name => (await send<UserResponse>('/profile', 'PATCH', { name })).user,
    changePassword: async input => { await send('/profile/password', 'POST', input); },
    save: async id => { await send('/favorites/' + id, 'PUT'); },
    remove: async id => { await send('/favorites/' + id, 'DELETE'); },
    lookupProduct: async (barcode, signal) =>
      (await send<ProductLookup>('/products/' + encodeURIComponent(barcode), 'GET', undefined, signal)).product,
    generateRecipe: async (input, signal) =>
      (await send<RecipeGenerationResult>('/recipes/generate', 'POST', input, signal)).recipe,
    listNotifications: signal => send<RecipeNoticeList>('/notifications', 'GET', undefined, signal),
    markNotificationsRead: signal => send('/notifications/read', 'POST', undefined, signal),
  };
}

export const api = createApi();
