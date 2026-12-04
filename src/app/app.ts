import { Component, inject, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { Footer } from './shared/footer/footer';
import { Header } from './shared/header/header';
import { AuthDialog } from './shared/profile/auth-dialog';
import { RegistrationEntry } from './shared/profile/registration-entry';

@Component({
  imports: [Header, RouterOutlet, Footer, AuthDialog],
  selector: 'app-root',
  styleUrl: './app.css',
  templateUrl: './app.html',
})
export class App {
  protected readonly registration = inject(RegistrationEntry);
  protected readonly title = signal('Plata');
}
