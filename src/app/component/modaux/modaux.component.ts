import { Component, signal, effect, inject } from '@angular/core';
import { NgClass } from '@angular/common';
import { CroissantService, Person } from '../../croissant.service';

const COLORS = Array.from({ length: 16 }, (_, i) => `c${i + 1}`);

function authErrorMessage(err: any): string {
  switch (err?.code) {
    case 'auth/email-already-in-use': return 'Un compte existe déjà avec cet email.';
    case 'auth/invalid-email':        return 'Email invalide.';
    case 'auth/network-request-failed': return 'Erreur réseau. Réessayez.';
    default: return 'Erreur lors de la création du compte.';
  }
}

@Component({
  selector: 'croissant-modaux',
  imports: [NgClass],
  templateUrl: './modaux.component.html',
  styleUrl: './modaux.component.css',
})
export class ModauxComponent {
  croissant = inject(CroissantService);
  showAddModal = this.croissant.showAddModal;
  showEditModal = this.croissant.showEditModal;
  editPerson = this.croissant.editPerson;
  personToDelete  = this.croissant.personToDelete;
  color = signal('c1');

  colors = COLORS;
  newName = signal('');
  newInitials = signal('');
  newEmail = signal('');
  newColor = signal('c1');
  creating = signal(false);
  createError = signal<string | null>(null);
  resetStatus = signal<'idle' | 'sending' | 'sent' | 'error'>('idle');

  constructor() {
    // Ferme la modal si la personne éditée a été supprimée
    effect(() => {
      const ep = this.editPerson();
      if (ep && !this.croissant.state().persons.find(p => p.id === ep.id)) {
        this.croissant.closeModals();
        this.croissant.editPerson.set(null);
      }
    });

    // Pré-remplit les champs et la couleur à l'ouverture de la modal edit
    effect(() => {
      const ep = this.editPerson();
      if (ep && this.showEditModal()) {
        this.resetStatus.set('idle');
        this.color.set(ep.color ?? 'c1');
        setTimeout(() => {
          const nameInput = document.getElementById('edit-name') as HTMLInputElement | null;
          if (nameInput) nameInput.value = ep.name;
          const initialsInput = document.getElementById('edit-initials') as HTMLInputElement | null;
          if (initialsInput) initialsInput.value = ep.initials ?? '';
          const emailInput = document.getElementById('edit-email') as HTMLInputElement | null;
          if (emailInput) emailInput.value = ep.email ?? '';
          const statusSelect = document.getElementById('edit-status') as HTMLSelectElement | null;
          if (statusSelect) statusSelect.value = ep.status === 'absent' ? 'absent' : 'disponible';
          const orderBaseInput = document.getElementById('edit-order-base') as HTMLInputElement | null;
          if (orderBaseInput) orderBaseInput.value = ep.orderBase !== undefined ? String(ep.orderBase) : '';
          document.querySelectorAll('#edit-color-picker .color-dot').forEach(dot => dot.classList.remove('selected'));
          document.querySelector(`#edit-color-picker .${ep.color}`)?.classList.add('selected');
        }, 0);
      }
    });
  }

  closeModalOutside(event: MouseEvent) {
    if ((event.target as HTMLElement).classList.contains('modal-overlay')) {
      this.croissant.personToDelete.set(null);
      this.croissant.closeModals();
    }
  }

  selectColor(event: MouseEvent) {
    const el = event.target as HTMLElement;
    if (el.dataset['class']) {
      this.color.set(el.dataset['class']);
      el.closest('.color-picker')?.querySelectorAll('.color-dot').forEach(dot => dot.classList.remove('selected'));
      el.classList.add('selected');
    }
  }

  addPerson() {
    const name     = (document.getElementById('add-name') as HTMLInputElement)?.value.trim();
    const initials = (document.getElementById('add-initials') as HTMLInputElement)?.value.trim().toUpperCase();
    const email    = (document.getElementById('add-email') as HTMLInputElement)?.value.trim().toLowerCase();
    const color    = this.color();
    if (!name || !initials) return;
    this.croissant.addPerson({ name, initials, color, ...(email ? { email } : {}) });
    this.croissant.showAddModal.set(false);
    (document.getElementById('add-name') as HTMLInputElement).value = '';
    (document.getElementById('add-initials') as HTMLInputElement).value = '';
    (document.getElementById('add-email') as HTMLInputElement).value = '';
    this.color.set('c1');
  }

  canEditStatus(): boolean {
    const ep = this.editPerson();
    if (!ep) return false;
    return this.croissant.isAdmin() || this.croissant.currentUser()?.email === ep.email;
  }

  saveEdit() {
    const ep = this.editPerson();
    if (!ep) return;
    const name     = (document.getElementById('edit-name') as HTMLInputElement)?.value.trim();
    const initials = (document.getElementById('edit-initials') as HTMLInputElement)?.value.trim().toUpperCase();
    const email    = (document.getElementById('edit-email') as HTMLInputElement)?.value.trim().toLowerCase();
    const statusVal = (document.getElementById('edit-status') as HTMLSelectElement)?.value;
    const color    = this.color();
    if (!name || !initials || !email) return;

    let status: Person['status'] = ep.status;
    if (this.canEditStatus()) {
      if (statusVal === 'absent') {
        status = 'absent';
      } else if (ep.status === 'absent' || ep.status === 'catch') {
        status = 'ok';
      }
    }

    const updated: Person = { ...ep, name, initials, status, color, email };
    if (status === 'ok') {
      updated.replacedBy = null;
      updated.absentDate = null;
      updated.catchupDate = null;
    }
    if (this.croissant.isAdmin()) {
      const orderBaseVal = (document.getElementById('edit-order-base') as HTMLInputElement)?.value;
      if (orderBaseVal !== '' && orderBaseVal !== undefined) updated.orderBase = Number(orderBaseVal);
    } else {
      delete (updated as any).email;
    }
    this.croissant.updatePerson(updated);
    this.croissant.closeModals();
    this.croissant.editPerson.set(null);
  }

  async resetPassword() {
    const email = this.editPerson()?.email;
    if (!email || this.resetStatus() === 'sending') return;
    this.resetStatus.set('sending');
    try {
      await this.croissant.resendPasswordEmail(email);
      this.resetStatus.set('sent');
    } catch (err) {
      console.error('[modaux] resetPassword failed:', err);
      this.resetStatus.set('error');
    }
  }

  cancelEdit() {
    this.croissant.closeModals();
    this.croissant.editPerson.set(null);
  }

  deletePerson() {
    const ep = this.editPerson();
    if (ep) this.croissant.personToDelete.set(ep);
  }

  confirmDelete() {
    const person = this.personToDelete();
    if (!person) return;
    this.croissant.deletePerson(person);
    this.croissant.personToDelete.set(null);
    this.croissant.closeModals();
    this.croissant.editPerson.set(null);
  }

  cancelDelete() {
    this.croissant.personToDelete.set(null);
  }

  confirmManualSwap() {
    this.croissant.closeModals();
  }

  // Le formulaire est vidé à la fermeture et non à l'ouverture : un effect()
  // sur l'ouverture s'exécute en différé et pouvait effacer une saisie déjà
  // commencée (course observée en e2e sur le build statique).
  closeCreateModal() {
    if (this.creating()) return;
    this.croissant.showCreateUserModal.set(false);
    this.resetCreateForm();
  }

  private resetCreateForm() {
    this.newName.set('');
    this.newInitials.set('');
    this.newEmail.set('');
    this.newColor.set('c1');
    this.createError.set(null);
  }

  // Pré-remplit les initiales à partir du nom tant que l'admin ne les a pas saisies.
  onNameInput(value: string) {
    const previousAuto = this.autoInitials(this.newName());
    this.newName.set(value);
    if (!this.newInitials() || this.newInitials() === previousAuto) {
      this.newInitials.set(this.autoInitials(value));
    }
  }

  private autoInitials(name: string): string {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return '';
    const letters = parts.length === 1 ? parts[0].slice(0, 2) : parts[0][0] + parts[parts.length - 1][0];
    return letters.toUpperCase();
  }

  async createUser() {
    const name = this.newName().trim();
    const initials = this.newInitials().trim().toUpperCase();
    const email = this.newEmail().trim().toLowerCase();
    if (!name || !initials || !email) {
      this.createError.set('Nom, initiales et email sont obligatoires.');
      return;
    }
    if (this.croissant.state().persons.some(p => p.email?.toLowerCase() === email)) {
      this.createError.set('Un membre utilise déjà cet email.');
      return;
    }

    this.creating.set(true);
    this.createError.set(null);
    try {
      await this.croissant.createUser({ name, initials, email, color: this.newColor() });
      this.croissant.showCreateUserModal.set(false);
      this.resetCreateForm();
      this.croissant.adminNotice.set(`Compte créé — email de définition du mot de passe envoyé à ${email}.`);
    } catch (err) {
      console.error('[modaux] createUser failed:', err);
      this.createError.set(authErrorMessage(err));
    } finally {
      this.creating.set(false);
    }
  }
}
