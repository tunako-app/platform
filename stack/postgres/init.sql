-- One database per service: the hub and each of the sixteen apps. Run once by the postgres image on first start.
CREATE DATABASE hub;
CREATE DATABASE chat;
CREATE DATABASE mail;
CREATE DATABASE crm;
CREATE DATABASE ai;
CREATE DATABASE docs;
CREATE DATABASE notes;
CREATE DATABASE drive;
CREATE DATABASE tasks;
CREATE DATABASE forms;
CREATE DATABASE home;
CREATE DATABASE expenses;
CREATE DATABASE people;
CREATE DATABASE vault;
CREATE DATABASE id;
CREATE DATABASE sign;
CREATE DATABASE devices;
