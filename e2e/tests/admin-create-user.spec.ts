/**
 * Création d'un utilisateur depuis l'écran admin : compte Auth + profil
 * users/{uid} en status "pending", visible uniquement dans l'admin jusqu'à
 * la première connexion, où il rejoint la rotation.
 */

import { test, expect } from '@playwright/test';
import { seedTestData, getUserDocByEmail, getPersonsByEmail, setAuthPassword } from '../helpers/seed';
import { loginAsAdmin, loginAs, logout } from '../helpers/auth';

const NEW_USER = { name: 'Sophie Lemaire', email: 'sophie@test.com', password: 'nouveau-mdp-123' };

test.describe('Admin — création d\'utilisateur', () => {
  test.beforeEach(async () => {
    await seedTestData();
  });

  test('crée un compte en attente, puis l\'ajoute à la rotation à la première connexion', async ({ page }) => {
    // Deux connexions complètes (admin puis nouvel utilisateur) : dépasse
    // régulièrement le timeout par défaut de 30 s sur une machine lente.
    test.setTimeout(90_000);
    await loginAsAdmin(page);
    await page.locator('[data-testid="nav-admin"]').click();

    await page.locator('[data-testid="create-user-btn"]').click();
    await page.locator('#create-user-name').fill(NEW_USER.name);
    await expect(page.locator('#create-user-initials')).toHaveValue('SL');
    await page.locator('#create-user-email').fill(NEW_USER.email);
    await page.locator('[data-testid="create-user-submit"]').click();

    await expect(page.locator('[data-testid="admin-notice"]')).toContainText(NEW_USER.email);
    await expect(page.locator(`#pending-list .pending-card[data-email="${NEW_USER.email}"]`)).toBeVisible();

    const profile = await getUserDocByEmail(NEW_USER.email);
    expect(profile?.['status']).toBe('pending');
    expect(profile?.['name']).toBe(NEW_USER.name);

    // Pas encore dans la rotation
    expect(await getPersonsByEmail(NEW_USER.email)).toHaveLength(0);
    await expect(page.locator('#rotation-list .person-card')).toHaveCount(5);

    // Doublon refusé
    await page.locator('[data-testid="create-user-btn"]').click();
    await page.locator('#create-user-name').fill('Autre');
    await page.locator('#create-user-email').fill(NEW_USER.email);
    await page.locator('[data-testid="create-user-submit"]').click();
    await expect(page.locator('[data-testid="create-user-error"]')).toContainText('existe déjà');
    await page.locator('[data-testid="create-user-cancel"]').click();
    await expect(page.locator('#create-user-modal')).not.toHaveClass(/open/);

    // Première connexion (mot de passe défini via le lien de réinitialisation)
    await logout(page);
    await setAuthPassword(NEW_USER.email, NEW_USER.password);
    await loginAs(page, NEW_USER.email, NEW_USER.password);

    await expect.poll(async () => (await getPersonsByEmail(NEW_USER.email)).length, { timeout: 10_000 }).toBe(1);
    const [person] = await getPersonsByEmail(NEW_USER.email);
    expect(person['name']).toBe(NEW_USER.name);
    expect(person['initials']).toBe('SL');
    expect(person['rank']).toBe(5);
    await expect(page.locator('#rotation-list .person-name', { hasText: NEW_USER.name })).toBeVisible();
    await expect.poll(async () => (await getUserDocByEmail(NEW_USER.email))?.['status']).toBe('active');
  });

  test('envoie un email de réinitialisation depuis la fiche d\'un membre', async ({ page }) => {
    await loginAsAdmin(page);
    await page.locator('[data-testid="nav-admin"]').click();
    await page.locator('#admin-list .person-card').first().click();
    await page.locator('[data-testid="edit-reset-password"]').click();
    await expect(page.locator('[data-testid="edit-reset-feedback"]')).toContainText('alice@test.com');
  });
});
