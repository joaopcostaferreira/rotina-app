// Configuração do projeto Firebase (Configurações do projeto > Seus apps > App da Web).
//
// Esses valores NÃO são secretos: eles identificam o projeto e podem ficar
// públicos no GitHub. Quem protege os dados são as regras do Firestore
// (arquivo firestore.rules), que só deixam cada pessoa ler/escrever os próprios dados.

export const firebaseConfig = {
  apiKey: 'AIzaSyBqTSi75VQ4xojupmVruSvAqFcx6V-Diyk',
  authDomain: 'rotina-app-4b367.firebaseapp.com',
  projectId: 'rotina-app-4b367',
  storageBucket: 'rotina-app-4b367.firebasestorage.app',
  messagingSenderId: '632004387570',
  appId: '1:632004387570:web:7ba46be7a03e799c9f666b',

  // Chave pública dos avisos com o app fechado (Configurações do projeto > Cloud Messaging >
  // Certificados push da Web). É pública: quem envia é o robô, com o login do dono, sem chave guardada.
  vapidKey: 'BLmgVxBHVsDZMgQ56KzEkLweqIzg4GlIIBMTeHXB-_I_byHc0qUIfvOABMxw3EynAfqyfc3QRHK9a1tjsfSkPD4',
};
